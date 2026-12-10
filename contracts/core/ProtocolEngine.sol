// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./STB.sol";
import "./GOV.sol";
import "./CollateralVault.sol";
import "./PriceOracle.sol";

/**
 * @dev Interface for DID Registry
 */
interface IDIDRegistry {
    function isDIDRegistered(address _wallet) external view returns (bool);
    function getDIDLevel(address _wallet) external view returns (uint256);
    function recordBehavior(address _wallet, int256 _delta) external;
}

interface IGOVRewardDistributor {
    function distributeReward(address user, uint256 stbAmount) external;
}
interface IGOVStaking {
    function stake(address user, uint256 amount) external;
    function unstake(address user, uint256 amount) external;
    function claimRewards(address user) external;
    function stakedBalanceOf(address user) external view returns (uint256);
}

/**
 * @title ProtocolEngine
 * @dev Core protocol engine implementing an over-collateralized stablecoin mechanism
 * Combines collateral backing with governance-token quota and DID-based credit tiers
 */
contract ProtocolEngine is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // Token contracts
    STB public stbToken;
    GOV public govToken;
    CollateralVault public vault;
    PriceOracle public oracle;

    // DID Registry for identity-based permissions
    IDIDRegistry public didRegistry;

    // GOV Reward Distributor for first-mint incentives
    IGOVRewardDistributor public govRewardDistributor;

    // Governance address (Governor contract)
    address public governor;

    // DID level to collateral ratio reduction mapping (in basis points)
    // Level 0 (no DID): 0% reduction
    // Level 1: 5% reduction (150% -> 142.5%)
    // Level 2: 10% reduction (150% -> 135%)
    // Level 3: 15% reduction (150% -> 127.5%)
    // Level 4: 20% reduction (150% -> 120%)
    mapping(uint256 => uint256) public didLevelCollateralReduction;

    // Minting quota multiplier based on DID level
    // Level 0: 1x, Level 1: 2x, Level 2: 3x, Level 3: 4x, Level 4: 5x
    mapping(uint256 => uint256) public didLevelQuotaMultiplier;

    // Collateral ratio (in basis points, 10000 = 100%)
    uint256 public collateralRatio;

    // Minimum and maximum collateral ratio
    uint256 public constant MIN_COLLATERAL_RATIO = 10000; // 100%
    uint256 public constant MAX_COLLATERAL_RATIO = 20000; // 200%

    // Collateral ratio step for adjustments
    uint256 public collateralRatioStep = 25; // 0.25%

    // GOV portion for minting (in basis points, 1000 = 10%)
    uint256 public govPortion = 1000; // 10%

    // Quota ratio: 1 GOV = quotaRatio STB minting limit
    uint256 public quotaRatio = 10; // 1 GOV = 10 STB

    // Minting and redemption fees (in basis points)
    uint256 public mintingFee = 30; // 0.3%
    uint256 public redemptionFee = 45; // 0.45%

    // Liquidation parameters
    uint256 public liquidationThreshold = 11000; // 110% - user can be liquidated if collateral ratio falls below this
    uint256 public liquidationBonus = 500; // 5% - bonus for liquidators
    uint256 public minLiquidationAmount = 1 * 1e18; // Minimum 1 STB to liquidate
    uint256 public maxLiquidationRatio = 5000; // 50% - max portion of user's STB debt liquidatable in one tx

    // Fee collector address
    address public treasury;

    // GOV Staking contract (holds staked GOV, distributes rewards)
    address public govStakingContract;
    // Supported collateral tokens
    address[] public supportedCollaterals;
    mapping(address => bool) public isCollateralSupported;

    // Paused state
    bool public paused;

    // Frozen accounts (for regulatory compliance)
    mapping(address => bool) public frozenAccounts;

    // Rescue backstop: issuer injects collateral to protect user positions
    mapping(address => mapping(address => uint256)) public rescueLien; // user => collateral => amount

    // Cumulative 20% owner fees from mint/redeem (read externally by frontend)
    uint256 public totalOwnerFees;

    // Per-user STB debt tracking (minted amount that must be repaid to reclaim collateral)
    mapping(address => uint256) public userDebt;

    // Per-collateral STB debt tracking (STB minted against each collateral type)
    mapping(address => uint256) public totalStbDebtByCollateral;

    // Guardian delegation: user => guardian (0 = none)
    mapping(address => address) public guardians;

    // SwapRouter for auto-liquidation ETH → USDC
    address public swapRouter;

    // Events
    event STBMinted(
        address indexed user,
        uint256 stbAmount,
        uint256 collateralAmount,
        uint256 govAmount,
        address collateralToken
    );
    event STBRedeemed(
        address indexed user,
        uint256 stbAmount,
        uint256 collateralAmount,
        uint256 govAmount,
        address collateralToken
    );
    event CollateralRatioUpdated(uint256 oldRatio, uint256 newRatio);
    event FeesUpdated(uint256 mintingFee, uint256 redemptionFee);
    event TreasuryUpdated(address indexed oldTreasury, address indexed newTreasury);
    event GovStakingContractSet(address indexed stakingContract);
    event CollateralAdded(address indexed collateral);
    event CollateralRemoved(address indexed collateral);
    event Paused(bool paused);
    event AccountFrozen(address indexed account, bool frozen);
    event GovPortionUpdated(uint256 oldPortion, uint256 newPortion);
    event QuotaRatioUpdated(uint256 oldRatio, uint256 newRatio);
    event GovernorUpdated(address indexed oldGovernor, address indexed newGovernor);
    event SwapRouterUpdated(address indexed oldRouter, address indexed newRouter);
    event Liquidation(
        address indexed user,
        address indexed liquidator,
        uint256 stbAmount,
        uint256 collateralSeized,
        address collateralToken
    );
    event LiquidationParametersUpdated(
        uint256 liquidationThreshold,
        uint256 liquidationBonus,
        uint256 minLiquidationAmount
    );
    event DebtMigrated(address indexed user, uint256 amount);
    event RescueBackstop(
        address indexed user,
        address indexed collateral,
        uint256 amount
    );
    event RescueRecovered(
        address indexed user,
        address indexed collateral,
        uint256 amount
    );
    event GuardianSet(address indexed user, address indexed guardian);
    event GuardianRemoved(address indexed user);
    event GuardianRedeem(
        address indexed user,
        address indexed guardian,
        uint256 stbAmount,
        uint256 collateralReturned,
        address collateralToken
    );
    event AutoLiquidation(
        address indexed user,
        uint256 stbBurned,
        uint256 ethSeized,
        uint256 usdcReceived
    );

    /**
     * @dev Constructor
     * @param initialOwner Address of the initial owner
     * @param _stbToken Address of the STB token
     * @param _govToken Address of the GOV token
     * @param _vault Address of the CollateralVault
     * @param _oracle Address of the PriceOracle
     * @param _initialCollateralRatio Initial collateral ratio (in basis points)
     */
    constructor(
        address initialOwner,
        address _stbToken,
        address _govToken,
        address payable _vault,
        address _oracle,
        uint256 _initialCollateralRatio
    ) Ownable(initialOwner) {
        require(_stbToken != address(0), "ProtocolEngine: invalid STB address");
        require(_govToken != address(0), "ProtocolEngine: invalid GOV address");
        require(_vault != address(0), "ProtocolEngine: invalid vault address");
        require(_oracle != address(0), "ProtocolEngine: invalid oracle address");
        require(
            _initialCollateralRatio >= MIN_COLLATERAL_RATIO &&
                _initialCollateralRatio <= MAX_COLLATERAL_RATIO,
            "ProtocolEngine: invalid collateral ratio"
        );

        stbToken = STB(_stbToken);
        govToken = GOV(_govToken);
        vault = CollateralVault(_vault);
        oracle = PriceOracle(_oracle);
        collateralRatio = _initialCollateralRatio;
        treasury = initialOwner;

        // Initialize DID level collateral ratio reductions (in basis points: 500 = 5%)
        // Level 0: no reduction, Levels 1-10: 5% per level up to 50%
        for (uint256 i = 0; i <= 10; i++) {
            didLevelCollateralReduction[i] = i * 500; // 5% per level
            didLevelQuotaMultiplier[i] = i + 1;       // 1x to 11x
        }
    }

    /**
     * @dev Set the DID Registry contract address
     * @param _didRegistry Address of the DID Registry contract
     */
    function setDIDRegistry(address _didRegistry) external onlyOwner {
        require(_didRegistry != address(0), "ProtocolEngine: invalid DID registry address");
        didRegistry = IDIDRegistry(_didRegistry);
    }

    function setGOVRewardDistributor(address _rewardDistributor) external onlyOwner {
        require(_rewardDistributor != address(0), "ProtocolEngine: invalid reward distributor address");
        govRewardDistributor = IGOVRewardDistributor(_rewardDistributor);
    }

    /**
     * @dev Get effective collateral ratio for a user based on their DID level
     * @param user Address of the user
     * @return effectiveRatio The effective collateral ratio in basis points
     */
    function getEffectiveCollateralRatio(address user) public view returns (uint256) {
        if (address(didRegistry) == address(0)) {
            return collateralRatio;
        }

        uint256 userLevel = didRegistry.getDIDLevel(user);
        uint256 reduction = didLevelCollateralReduction[userLevel];

        // Apply reduction to current collateral ratio
        uint256 effectiveRatio = collateralRatio * (10000 - reduction) / 10000;
        return effectiveRatio;
    }

    /**
     * @dev Get minting quota multiplier for a user based on their DID level
     * @param user Address of the user
     * @return multiplier The quota multiplier
     */
    function getDIDQuotaMultiplier(address user) public view returns (uint256) {
        if (address(didRegistry) == address(0)) {
            return 1;
        }

        uint256 userLevel = didRegistry.getDIDLevel(user);
        return didLevelQuotaMultiplier[userLevel];
    }

    /**
     * @dev Modifier to check if the protocol is not paused
     */
    modifier whenNotPaused() {
        require(!paused, "ProtocolEngine: protocol is paused");
        _;
    }

    /**
     * @dev Modifier to check if an account is not frozen
     */
    modifier whenNotFrozen(address account) {
        require(!frozenAccounts[account], "ProtocolEngine: account is frozen");
        _;
    }

    /**
     * @dev Modifier to restrict access to only the Governor
     */
    modifier onlyGovernance() {
        require(msg.sender == governor, "ProtocolEngine: caller is not the governor");
        _;
    }

    /**
     * @dev Set the Governor contract address
     * @param _governor Address of the Governor contract
     */
    function setGovernor(address _governor) external onlyOwner {
        require(_governor != address(0), "ProtocolEngine: invalid governor address");
        address oldGovernor = governor;
        governor = _governor;
        emit GovernorUpdated(oldGovernor, _governor);
    }

    /**
     * @dev Add a supported collateral token
     * @param collateral Address of the collateral token
     */
    function addCollateral(address collateral) external onlyOwner {
        require(!isCollateralSupported[collateral], "ProtocolEngine: collateral already supported");
        supportedCollaterals.push(collateral);
        isCollateralSupported[collateral] = true;
        emit CollateralAdded(collateral);
    }

    /**
     * @dev Remove a supported collateral token
     * @param collateral Address of the collateral token
     */
    function removeCollateral(address collateral) external onlyOwner {
        require(isCollateralSupported[collateral], "ProtocolEngine: collateral not supported");
        isCollateralSupported[collateral] = false;

        // Remove from supportedCollaterals array
        uint256 len = supportedCollaterals.length;
        for (uint256 i = 0; i < len; i++) {
            if (supportedCollaterals[i] == collateral) {
                supportedCollaterals[i] = supportedCollaterals[len - 1];
                supportedCollaterals.pop();
                break;
            }
        }

        emit CollateralRemoved(collateral);
    }

    /**
     * @dev Set GOV portion for minting
     * @param newPortion New GOV portion (in basis points, max 5000 = 50%)
     */
    function setGovPortion(uint256 newPortion) external onlyGovernance {
        require(newPortion <= 5000, "ProtocolEngine: GOV portion too high");
        uint256 oldPortion = govPortion;
        govPortion = newPortion;
        emit GovPortionUpdated(oldPortion, newPortion);
    }

    /**
     * @dev Set quota ratio
     * @param newRatio New quota ratio (1 GOV = newRatio STB)
     */
    function setQuotaRatio(uint256 newRatio) external onlyGovernance {
        require(newRatio > 0, "ProtocolEngine: quota ratio must be positive");
        uint256 oldRatio = quotaRatio;
        quotaRatio = newRatio;
        emit QuotaRatioUpdated(oldRatio, newRatio);
    }

    /**
     * @dev Check if the user has sufficient GOV quota to mint the requested amount
     * @param user Address of the user
     * @param stbAmount Amount of STB to mint
     */
    function checkMintQuota(address user, uint256 stbAmount) public view returns (bool) {
        uint256 govBalance = govToken.balanceOf(user);
        if (govStakingContract != address(0)) {
            govBalance += IGOVStaking(govStakingContract).stakedBalanceOf(user);
        }
        uint256 didMultiplier = getDIDQuotaMultiplier(user);
        uint256 maxMint = govBalance * quotaRatio * didMultiplier;
        require(stbAmount <= maxMint, "ProtocolEngine: exceeds mint quota");
        return true;
    }

    /**
     * @dev Mint STB tokens using collateral and GOV tokens
     * @param collateralToken Address of the collateral token (address(0) for ETH)
     * @param collateralAmount Amount of collateral to deposit
     * @param stbAmount Amount of STB to mint
     */
    function mintSTB(
        address collateralToken,
        uint256 collateralAmount,
        uint256 stbAmount
    ) external payable nonReentrant whenNotPaused whenNotFrozen(msg.sender) {
        require(stbAmount > 0, "ProtocolEngine: STB amount must be greater than 0");
        require(
            address(didRegistry) == address(0) || didRegistry.isDIDRegistered(msg.sender),
            "ProtocolEngine: DID not registered"
        );

        // Check GOV quota
        checkMintQuota(msg.sender, stbAmount);

        // Calculate required collateral and GOV amounts
        (uint256 requiredCollateral, uint256 requiredGov) = calculateMintAmounts(
            collateralToken,
            stbAmount
        );

        require(
            collateralAmount >= requiredCollateral,
            "ProtocolEngine: insufficient collateral"
        );

        // Handle collateral deposit
        if (collateralToken == address(0)) {
            // ETH collateral - use existing vault balance if available
            uint256 existingEth = vault.getUserCollateralBalance(msg.sender, address(0));
            if (existingEth < requiredCollateral) {
                uint256 ethShortfall = requiredCollateral - existingEth;
                vault.depositETH{value: ethShortfall}(msg.sender);
            }
            // Refund excess ETH
            if (msg.value > 0) {
                uint256 ethUsed = existingEth >= requiredCollateral ? 0 : requiredCollateral - existingEth;
                if (msg.value > ethUsed) {
                    uint256 refund = msg.value - ethUsed;
                    (bool sent, ) = payable(msg.sender).call{value: refund}("");
                    require(sent, "ProtocolEngine: ETH refund failed");
                }
            }
        } else {
            // ERC20 collateral
            require(isCollateralSupported[collateralToken], "ProtocolEngine: collateral not supported");
            // Use existing vault balance if available; only transfer the shortfall
            uint256 existingBalance = vault.getUserCollateralBalance(msg.sender, collateralToken);
            if (existingBalance >= requiredCollateral) {
                // Already enough in vault, no transfer needed
            } else {
                uint256 shortfall = requiredCollateral - existingBalance;
                IERC20(collateralToken).transferFrom(msg.sender, address(vault), shortfall);
                vault.depositCollateral(msg.sender, collateralToken, shortfall);
            }
        }

        // Transfer GOV tokens from user → engine → staking
        if (requiredGov > 0) {
            govToken.transferFrom(msg.sender, address(this), requiredGov);
            if (govStakingContract != address(0)) {
                govToken.transfer(govStakingContract, requiredGov);
                IGOVStaking(govStakingContract).stake(msg.sender, requiredGov);
            }
        }

        // Calculate and collect minting fee (80% stakers, 20% protocol owner)
        uint256 fee = (stbAmount * mintingFee) / 10000;
        uint256 stbToMint = stbAmount - fee;

        // Mint STB tokens
        stbToken.mint(msg.sender, stbToMint);
        if (fee > 0) {
            uint256 stakerFee = (fee * 80) / 100;
            uint256 ownerFee = fee - stakerFee;
            stbToken.mint(treasury, stakerFee);
            if (ownerFee > 0) {
                stbToken.mint(owner(), ownerFee);
                totalOwnerFees += ownerFee;
            }
        }

        // Track user debt (STB amount that must be repaid to reclaim collateral)
        // Use stbToMint (after fee) so debt matches the user's actual STB balance
        bool isFirstMint = userDebt[msg.sender] == 0;
        userDebt[msg.sender] += stbToMint;
        totalStbDebtByCollateral[collateralToken] += stbToMint;

        // Record behavior score: first mint +10, every full 100 STB +1
        if (address(didRegistry) != address(0)) {
            uint256 mintScore = (isFirstMint ? 10 : 0) + (stbAmount / (100 * 1e18));
            if (mintScore > 0) {
                didRegistry.recordBehavior(msg.sender, int256(mintScore));
            }
        }

        // Distribute first-mint GOV reward if distributor is set
        if (address(govRewardDistributor) != address(0)) {
            govRewardDistributor.distributeReward(msg.sender, stbAmount);
        }

        emit STBMinted(msg.sender, stbAmount, requiredCollateral, requiredGov, collateralToken);
    }

    /**
     * @dev Redeem STB tokens for collateral and GOV tokens
     * @param collateralToken Address of the collateral token to receive (address(0) for ETH)
     * @param stbAmount Amount of STB to redeem
     */
    function redeemSTB(
        address collateralToken,
        uint256 stbAmount
    ) external nonReentrant whenNotPaused whenNotFrozen(msg.sender) {
        require(stbAmount > 0, "ProtocolEngine: STB amount must be greater than 0");
        require(
            address(didRegistry) == address(0) || didRegistry.isDIDRegistered(msg.sender),
            "ProtocolEngine: DID not registered"
        );
        require(
            stbToken.balanceOf(msg.sender) >= stbAmount,
            "ProtocolEngine: insufficient STB balance"
        );
        require(
            userDebt[msg.sender] >= stbAmount,
            "ProtocolEngine: redemption exceeds debt"
        );

        // Calculate redemption amounts
        (uint256 collateralToReturn, uint256 govToReturn) = calculateRedeemAmountsForUser(
            msg.sender,
            collateralToken,
            stbAmount
        );

        // Cap collateral return at user's actual balance (for under-collateralized positions)
        uint256 userCollateralBalance = vault.getUserCollateralBalance(msg.sender, collateralToken);
        if (collateralToReturn > userCollateralBalance) {
            collateralToReturn = userCollateralBalance;
        }

        // If partial redemption, ensure remaining position meets minimum collateral ratio
        uint256 remainingDebt = userDebt[msg.sender] > stbAmount ? userDebt[msg.sender] - stbAmount : 0;
        if (remainingDebt > 0) {
            uint256 remainingCollateral = userCollateralBalance - collateralToReturn;
            uint256 stbPrice = oracle.getPrice(address(stbToken));
            uint256 collateralPrice = oracle.getPrice(collateralToken);
            uint256 collateralDecimals = collateralToken == address(0) ? 18 : ERC20(collateralToken).decimals();
            uint256 remainingCollateralValue = (remainingCollateral * collateralPrice) / (10 ** collateralDecimals);
            uint256 remainingSTBValue = (remainingDebt * stbPrice) / 1e18;
            uint256 remainingRatio = remainingSTBValue > 0
                ? (remainingCollateralValue * 10000) / remainingSTBValue
                : type(uint256).max;
            require(remainingRatio >= MIN_COLLATERAL_RATIO,
                "ProtocolEngine: redemption would break min collateral ratio");
        }

        // If full debt repayment, return ALL collateral to avoid dust from integer math
        if (remainingDebt == 0) {
            collateralToReturn = userCollateralBalance;
        }

        // Calculate and deduct redemption fee (80% stakers, 20% protocol owner)
        uint256 fee = (stbAmount * redemptionFee) / 10000;
        uint256 stbToBurn = stbAmount - fee;

        // Burn STB tokens
        stbToken.burn(msg.sender, stbToBurn);
        if (fee > 0) {
            uint256 stakerFee = (fee * 80) / 100;
            uint256 ownerFee = fee - stakerFee;
            stbToken.transferFrom(msg.sender, treasury, stakerFee);
            if (ownerFee > 0) {
                stbToken.transferFrom(msg.sender, owner(), ownerFee);
                totalOwnerFees += ownerFee;
            }
        }

        // Repay rescue lien first, remainder goes to user
        uint256 lienToRepay = rescueLien[msg.sender][collateralToken];
        if (lienToRepay > collateralToReturn) {
            lienToRepay = collateralToReturn;
        }
        uint256 userCollateralReturn = collateralToReturn - lienToRepay;

        // Return collateral
        if (collateralToken == address(0)) {
            // ETH collateral
            vault.withdrawETH(msg.sender, collateralToReturn);
            if (lienToRepay > 0) {
                rescueLien[msg.sender][collateralToken] -= lienToRepay;
                (bool sentOwner, ) = payable(owner()).call{value: lienToRepay}("");
                require(sentOwner, "ProtocolEngine: ETH lien repay failed");
                emit RescueRecovered(msg.sender, collateralToken, lienToRepay);
            }
            if (userCollateralReturn > 0) {
                (bool sent, ) = payable(msg.sender).call{value: userCollateralReturn}("");
                require(sent, "ProtocolEngine: ETH refund failed");
            }
        } else {
            // ERC20 collateral
            require(isCollateralSupported[collateralToken], "ProtocolEngine: collateral not supported");
            vault.withdrawCollateral(msg.sender, collateralToken, collateralToReturn);
            // Transfer collateral from vault (via engine) to owner for lien, user for remainder
            if (lienToRepay > 0) {
                rescueLien[msg.sender][collateralToken] -= lienToRepay;
                IERC20(collateralToken).safeTransfer(owner(), lienToRepay);
                emit RescueRecovered(msg.sender, collateralToken, lienToRepay);
            }
            if (userCollateralReturn > 0) {
                IERC20(collateralToken).safeTransfer(msg.sender, userCollateralReturn);
            }
        }

        // Return GOV tokens via staking (or directly if staking not set)
        if (govToReturn > 0) {
            if (govStakingContract != address(0)) {
                IGOVStaking(govStakingContract).unstake(msg.sender, govToReturn);
            } else {
                govToken.transfer(msg.sender, govToReturn);
            }
        }

        // Reduce user debt
        userDebt[msg.sender] -= stbAmount;
        if (totalStbDebtByCollateral[collateralToken] >= stbAmount) {
            totalStbDebtByCollateral[collateralToken] -= stbAmount;
        } else {
            totalStbDebtByCollateral[collateralToken] = 0;
        }

        // Record behavior score: successful redemption +5
        if (address(didRegistry) != address(0)) {
            didRegistry.recordBehavior(msg.sender, 5);
        }

        emit STBRedeemed(msg.sender, stbAmount, collateralToReturn, govToReturn, collateralToken);
    }

    /**
     * @dev Calculate required collateral and GOV amounts for minting (for specific user with DID)
     * @param user Address of the user minting
     * @param collateralToken Address of the collateral token
     * @param stbAmount Amount of STB to mint
     * @return requiredCollateral Required collateral amount
     * @return requiredGov Required GOV amount
     */
    function calculateMintAmountsForUser(
        address user,
        address collateralToken,
        uint256 stbAmount
    ) public view returns (uint256 requiredCollateral, uint256 requiredGov) {
        // Get prices from oracle
        uint256 stbPrice = oracle.getPrice(address(stbToken)); // Should be ~1 USD
        uint256 collateralPrice = oracle.getPrice(collateralToken);

        // Calculate total value needed in USD (with 8 decimals)
        uint256 totalValueNeeded = (stbAmount * stbPrice) / 1e18;

        // Calculate collateral portion using effective collateral ratio based on user's DID level
        uint256 effectiveCollateralRatio = getEffectiveCollateralRatio(user);
        uint256 collateralValueNeeded = (totalValueNeeded * effectiveCollateralRatio) / 10000;

        // Adjust for collateral token decimals
        uint256 collateralDecimals = 18; // Default to 18 for ETH
        if (collateralToken != address(0)) {
            collateralDecimals = ERC20(collateralToken).decimals();
        }
        requiredCollateral = (collateralValueNeeded * (10 ** collateralDecimals)) / collateralPrice;

        // Calculate GOV portion based on govPortion
        requiredGov = (stbAmount * govPortion) / 10000;

        return (requiredCollateral, requiredGov);
    }

    /**
     * @dev Calculate required collateral and GOV amounts for minting (backward compatible)
     * @param collateralToken Address of the collateral token
     * @param stbAmount Amount of STB to mint
     * @return requiredCollateral Required collateral amount
     * @return requiredGov Required GOV amount
     */
    function calculateMintAmounts(
        address collateralToken,
        uint256 stbAmount
    ) public view returns (uint256 requiredCollateral, uint256 requiredGov) {
        return calculateMintAmountsForUser(msg.sender, collateralToken, stbAmount);
    }

    /**
     * @dev Calculate collateral and GOV amounts to return for redemption (with user DID)
     * @param user Address of the user redeeming
     * @param collateralToken Address of the collateral token
     * @param stbAmount Amount of STB to redeem
     * @return collateralToReturn Collateral amount to return
     * @return govToReturn GOV amount to return
     */
    function calculateRedeemAmountsForUser(
        address user,
        address collateralToken,
        uint256 stbAmount
    ) public view returns (uint256 collateralToReturn, uint256 govToReturn) {
        uint256 stbPrice = oracle.getPrice(address(stbToken));
        uint256 collateralPrice = oracle.getPrice(collateralToken);

        uint256 totalValueToReturn = (stbAmount * stbPrice) / 1e18;

        uint256 effectiveCollateralRatio = getEffectiveCollateralRatio(user);
        uint256 collateralValueToReturn = (totalValueToReturn * effectiveCollateralRatio) / 10000;

        uint256 collateralDecimals = 18;
        if (collateralToken != address(0)) {
            collateralDecimals = ERC20(collateralToken).decimals();
        }
        collateralToReturn = (collateralValueToReturn * (10 ** collateralDecimals)) / collateralPrice;

        // GOV portion based on govPortion, minimum 1 wei to avoid zero return
        govToReturn = (stbAmount * govPortion) / 10000;
        if (govToReturn == 0 && govPortion > 0) {
            govToReturn = 1;
        }

        return (collateralToReturn, govToReturn);
    }

    /**
     * @dev Calculate collateral and GOV amounts to return for redemption (backward compatible)
     * @param collateralToken Address of the collateral token
     * @param stbAmount Amount of STB to redeem
     * @return collateralToReturn Collateral amount to return
     * @return govToReturn GOV amount to return
     */
    function calculateRedeemAmounts(
        address collateralToken,
        uint256 stbAmount
    ) public view returns (uint256 collateralToReturn, uint256 govToReturn) {
        return calculateRedeemAmountsForUser(msg.sender, collateralToken, stbAmount);
    }

    /**
     * @dev Adjust collateral ratio up
     */
    function increaseCollateralRatio() external onlyGovernance {
        uint256 newRatio = collateralRatio + collateralRatioStep;
        require(newRatio <= MAX_COLLATERAL_RATIO, "ProtocolEngine: ratio exceeds maximum");
        uint256 oldRatio = collateralRatio;
        collateralRatio = newRatio;
        emit CollateralRatioUpdated(oldRatio, newRatio);
    }

    /**
     * @dev Adjust collateral ratio down
     */
    function decreaseCollateralRatio() external onlyGovernance {
        require(
            collateralRatio >= collateralRatioStep,
            "ProtocolEngine: ratio below minimum"
        );
        uint256 newRatio = collateralRatio - collateralRatioStep;
        require(newRatio >= MIN_COLLATERAL_RATIO, "ProtocolEngine: ratio below minimum");
        uint256 oldRatio = collateralRatio;
        collateralRatio = newRatio;
        emit CollateralRatioUpdated(oldRatio, newRatio);
    }

    /**
     * @dev Set collateral ratio step
     * @param step New step value (in basis points)
     */
    function setCollateralRatioStep(uint256 step) external onlyGovernance {
        require(step > 0 && step <= 1000, "ProtocolEngine: invalid step");
        collateralRatioStep = step;
    }

    /**
     * @dev Update minting and redemption fees
     * @param _mintingFee New minting fee (in basis points)
     * @param _redemptionFee New redemption fee (in basis points)
     */
    function setFees(uint256 _mintingFee, uint256 _redemptionFee) external onlyGovernance {
        require(_mintingFee <= 500, "ProtocolEngine: minting fee too high");
        require(_redemptionFee <= 500, "ProtocolEngine: redemption fee too high");
        mintingFee = _mintingFee;
        redemptionFee = _redemptionFee;
        emit FeesUpdated(_mintingFee, _redemptionFee);
    }

    /**
     * @dev Set treasury address (receives protocol fees)
     * @param _treasury New treasury address
     */
    function setTreasury(address _treasury) external onlyOwner {
        require(_treasury != address(0), "ProtocolEngine: invalid treasury");
        address oldTreasury = treasury;
        treasury = _treasury;
        emit TreasuryUpdated(oldTreasury, _treasury);
    }

    /**
     * @dev Set GOV Staking contract address
     * @param _staking Staking contract address
     */
    function setGovStakingContract(address _staking) external onlyOwner {
        require(_staking != address(0), "ProtocolEngine: invalid staking contract");
        govStakingContract = _staking;
        emit GovStakingContractSet(_staking);
    }

    /**
     * @dev Pause or unpause the protocol
     * @param _paused Pause state
     */
    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit Paused(_paused);
    }

    /**
     * @dev Freeze or unfreeze an account
     * @param account Address of the account
     * @param frozen Freeze state
     */
    function setAccountFrozen(address account, bool frozen) external onlyOwner {
        frozenAccounts[account] = frozen;
        emit AccountFrozen(account, frozen);
    }

    /**
     * @dev Get supported collaterals count
     */
    function getSupportedCollateralsCount() external view returns (uint256) {
        return supportedCollaterals.length;
    }

    /**
     * @dev Check if a user can be liquidated
     * @param user Address of the user to check
     * @return liquidatable Whether the user can be liquidated
     * @return userCollateralRatio The user's current collateral ratio
     */
    function checkLiquidatable(address user) public view returns (bool liquidatable, uint256 userCollateralRatio) {
        // Get user's STB debt (minted amount that must be repaid)
        uint256 userSTBDebt = userDebt[user];
        if (userSTBDebt == 0) {
            return (false, 0);
        }

        // Calculate total collateral value
        uint256 totalCollateralValue = 0;
        
        // Check all supported collaterals
        for (uint256 i = 0; i < supportedCollaterals.length; i++) {
            address collateralToken = supportedCollaterals[i];
            uint256 userCollateralBalance = vault.getUserCollateralBalance(user, collateralToken);
            
            if (userCollateralBalance > 0) {
                uint256 collateralPrice = oracle.getPrice(collateralToken);
                uint256 collateralDecimals = ERC20(collateralToken).decimals();
                uint256 collateralValue = (userCollateralBalance * collateralPrice) / (10 ** collateralDecimals);
                totalCollateralValue += collateralValue;
            }
        }

        // Also check ETH collateral
        uint256 userETHBalance = vault.getUserCollateralBalance(user, address(0));
        if (userETHBalance > 0) {
            uint256 ethPrice = oracle.getPrice(address(0));
            uint256 ethValue = (userETHBalance * ethPrice) / 1e18;
            totalCollateralValue += ethValue;
        }

        // Get STB price (should be ~1 USD)
        uint256 stbPrice = oracle.getPrice(address(stbToken));
        
        // Calculate collateral ratio: (collateralValue / stbValue) * 10000
        uint256 stbValue = (userSTBDebt * stbPrice) / 1e18;
        userCollateralRatio = stbValue > 0 ? (totalCollateralValue * 10000) / stbValue : 0;

        // User can be liquidated if collateral ratio is below threshold
        liquidatable = userCollateralRatio < liquidationThreshold;
    }

    /**
     * @dev Calculate liquidation amounts
     * @param user Address of the user being liquidated
     * @param collateralToken Address of the collateral token to seize
     * @param stbAmount Amount of STB to liquidate
     * @return collateralToSeize Amount of collateral to seize
     * @return stbToRepay Amount of STB to repay
     */
    function calculateLiquidationAmounts(
        address user,
        address collateralToken,
        uint256 stbAmount
    ) public view returns (uint256 collateralToSeize, uint256 stbToRepay) {
        require(stbAmount >= minLiquidationAmount, "ProtocolEngine: below minimum liquidation amount");
        require(userDebt[user] >= stbAmount, "ProtocolEngine: insufficient user STB debt");

        // Get prices
        uint256 stbPrice = oracle.getPrice(address(stbToken));
        uint256 collateralPrice = oracle.getPrice(collateralToken);

        // Calculate STB value in USD (with 8 decimals)
        uint256 stbValue = (stbAmount * stbPrice) / 1e18;

        // Calculate collateral value to seize (with liquidation bonus)
        // collateralValue = stbValue * (1 + liquidationBonus/10000)
        uint256 collateralValueToSeize = (stbValue * (10000 + liquidationBonus)) / 10000;

        // Convert to collateral token amount
        uint256 collateralDecimals = collateralToken == address(0) ? 18 : ERC20(collateralToken).decimals();
        collateralToSeize = (collateralValueToSeize * (10 ** collateralDecimals)) / collateralPrice;

        stbToRepay = stbAmount;
    }

    /**
     * @dev Liquidate a user's position
     * @param user Address of the user to liquidate
     * @param collateralToken Address of the collateral token to seize
     * @param stbAmount Amount of STB to liquidate
     */
    function liquidate(
        address user,
        address collateralToken,
        uint256 stbAmount
    ) external nonReentrant whenNotPaused {
        require(stbAmount > 0, "ProtocolEngine: STB amount must be greater than 0");
        require(user != msg.sender, "ProtocolEngine: cannot liquidate yourself");
        require(
            collateralToken == address(0) || isCollateralSupported[collateralToken],
            "ProtocolEngine: collateral not supported"
        );

        // Check if user is liquidatable
        (bool liquidatable, ) = checkLiquidatable(user);
        require(liquidatable, "ProtocolEngine: user not liquidatable");

        // Enforce max liquidation ratio (close factor)
        uint256 userSTBDebt = userDebt[user];
        uint256 maxLiquidatable = (userSTBDebt * maxLiquidationRatio) / 10000;
        require(stbAmount <= maxLiquidatable, "ProtocolEngine: exceeds max liquidation ratio");

        // Calculate liquidation amounts
        (uint256 collateralToSeize, uint256 stbToRepay) = calculateLiquidationAmounts(
            user,
            collateralToken,
            stbAmount
        );

        // Check if user has enough collateral
        uint256 userCollateralBalance = vault.getUserCollateralBalance(user, collateralToken);
        require(
            userCollateralBalance >= collateralToSeize,
            "ProtocolEngine: insufficient collateral balance"
        );

        // Transfer STB from liquidator to protocol
        stbToken.transferFrom(msg.sender, address(this), stbToRepay);

        // Burn the STB
        stbToken.burn(address(this), stbToRepay);

        // Reduce user's debt obligation
        userDebt[user] -= stbToRepay;
        if (totalStbDebtByCollateral[collateralToken] >= stbToRepay) {
            totalStbDebtByCollateral[collateralToken] -= stbToRepay;
        } else {
            totalStbDebtByCollateral[collateralToken] = 0;
        }

        // Seize collateral from user and give to liquidator
        if (collateralToken == address(0)) {
            // ETH collateral
            vault.withdrawETH(user, collateralToSeize);
            (bool sent, ) = payable(msg.sender).call{value: collateralToSeize}("");
            require(sent, "ProtocolEngine: ETH transfer failed");
        } else {
            // ERC20 collateral
            vault.withdrawCollateral(user, collateralToken, collateralToSeize);
            IERC20(collateralToken).safeTransfer(msg.sender, collateralToSeize);
        }

        emit Liquidation(user, msg.sender, stbAmount, collateralToSeize, collateralToken);
    }

    /**
     * @dev Set liquidation parameters (governance only)
     * @param _liquidationThreshold New liquidation threshold (in basis points)
     * @param _liquidationBonus New liquidation bonus (in basis points)
     * @param _minLiquidationAmount New minimum liquidation amount
     */
    function setLiquidationParameters(
        uint256 _liquidationThreshold,
        uint256 _liquidationBonus,
        uint256 _minLiquidationAmount,
        uint256 _maxLiquidationRatio
    ) external onlyGovernance {
        require(
            _liquidationThreshold >= 10000 && _liquidationThreshold <= 20000,
            "ProtocolEngine: invalid liquidation threshold"
        );
        require(
            _liquidationBonus >= 0 && _liquidationBonus <= 2000,
            "ProtocolEngine: invalid liquidation bonus"
        );
        require(_minLiquidationAmount > 0, "ProtocolEngine: invalid minimum liquidation amount");
        require(
            _maxLiquidationRatio > 0 && _maxLiquidationRatio <= 10000,
            "ProtocolEngine: invalid max liquidation ratio"
        );

        liquidationThreshold = _liquidationThreshold;
        liquidationBonus = _liquidationBonus;
        minLiquidationAmount = _minLiquidationAmount;
        maxLiquidationRatio = _maxLiquidationRatio;

        emit LiquidationParametersUpdated(_liquidationThreshold, _liquidationBonus, _minLiquidationAmount);
    }

    /**
     * @dev Set user debt for migration purposes (owner only)
     * @param user Address of the user
     * @param amount New debt amount
     */
    function setUserDebt(address user, uint256 amount) external onlyOwner {
        userDebt[user] = amount;
        emit DebtMigrated(user, amount);
    }

    /**
     * @dev Set total STB debt for a collateral type (migration only)
     * @param collateralToken Address of the collateral token
     * @param amount Total STB debt to set
     */
    function setTotalStbDebtByCollateral(address collateralToken, uint256 amount) external onlyOwner {
        totalStbDebtByCollateral[collateralToken] = amount;
    }

    /**
     * @dev Rescue backstop: issuer injects collateral to protect a user position
     *      when liquidation is not viable (e.g., collateral ratio < 95%).
     *      The injected amount is recorded as a lien and repaid first on redemption.
     * @param user Address of the user to backstop
     * @param collateralToken Address of the collateral token
     * @param amount Amount of collateral to inject
     */
    function rescueBackstop(
        address user,
        address collateralToken,
        uint256 amount
    ) external onlyOwner {
        require(amount > 0, "ProtocolEngine: amount must be > 0");
        require(isCollateralSupported[collateralToken] || collateralToken == address(0),
            "ProtocolEngine: collateral not supported");

        // Transfer collateral from owner to vault and credit to user
        if (collateralToken == address(0)) {
            // ETH backstop not directly supported via this path; use ERC20
            revert("ProtocolEngine: use ERC20 for backstop");
        } else {
            IERC20(collateralToken).safeTransferFrom(msg.sender, address(vault), amount);
            vault.depositCollateral(user, collateralToken, amount);
        }

        rescueLien[user][collateralToken] += amount;
        emit RescueBackstop(user, collateralToken, amount);
    }

    /**
     * @dev Recover rescue lien from a user whose position is healthy again
     * @param user Address of the user
     * @param collateralToken Address of the collateral token
     * @param amount Amount to recover
     */
    function recoverRescue(
        address user,
        address collateralToken,
        uint256 amount
    ) external onlyOwner {
        require(amount > 0, "ProtocolEngine: amount must be > 0");
        require(rescueLien[user][collateralToken] >= amount,
            "ProtocolEngine: lien insufficient");

        // Check user is still healthy after recovery
        uint256 userCollateral = vault.getUserCollateralBalance(user, collateralToken);
        require(userCollateral >= amount, "ProtocolEngine: user collateral insufficient");

        rescueLien[user][collateralToken] -= amount;
        vault.withdrawCollateral(user, collateralToken, amount);
        IERC20(collateralToken).safeTransfer(msg.sender, amount);

        emit RescueRecovered(user, collateralToken, amount);
    }

    // ---------- SwapRouter config ----------

    function setSwapRouter(address _swapRouter) external onlyOwner {
        require(_swapRouter != address(0), "ProtocolEngine: invalid swap router");
        address oldRouter = swapRouter;
        swapRouter = _swapRouter;
        emit SwapRouterUpdated(oldRouter, _swapRouter);
    }

    // ---------- Guardian delegation ----------

    /**
     * @dev Authorize a guardian to manage the user's position
     * @param guardian Address of the guardian (set to zero to remove)
     */
    function setGuardian(address guardian) external {
        require(guardian != msg.sender, "ProtocolEngine: cannot set self as guardian");
        guardians[msg.sender] = guardian;
        emit GuardianSet(msg.sender, guardian);
    }

    /**
     * @dev Remove the guardian authorization
     */
    function removeGuardian() external {
        require(guardians[msg.sender] != address(0), "ProtocolEngine: no guardian set");
        delete guardians[msg.sender];
        emit GuardianRemoved(msg.sender);
    }

    /**
     * @dev Guardian redeems STB on behalf of a user to reduce their debt
     *      and improve collateral ratio. Follows the same logic as redeemSTB
     *      but operates on the user's position.
     * @param user Address of the user whose position to manage
     * @param collateralToken Address of the collateral token to return
     * @param stbAmount Amount of STB to redeem
     */
    function guardianRedeem(
        address user,
        address collateralToken,
        uint256 stbAmount
    ) external nonReentrant whenNotPaused whenNotFrozen(user) {
        require(guardians[user] == msg.sender, "ProtocolEngine: not authorized guardian");
        require(stbAmount > 0, "ProtocolEngine: STB amount must be greater than 0");
        require(
            address(didRegistry) == address(0) || didRegistry.isDIDRegistered(user),
            "ProtocolEngine: user DID not registered"
        );
        require(
            stbToken.balanceOf(user) >= stbAmount,
            "ProtocolEngine: insufficient STB balance"
        );

        // Calculate redemption amounts for the user
        (uint256 collateralToReturn, uint256 govToReturn) = calculateRedeemAmountsForUser(
            user,
            collateralToken,
            stbAmount
        );

        // Cap collateral return at user's actual vault balance
        uint256 userCollateralBalance = vault.getUserCollateralBalance(user, collateralToken);
        if (collateralToReturn > userCollateralBalance) {
            collateralToReturn = userCollateralBalance;
        }

        // If partial redemption, ensure remaining position meets minimum collateral ratio
        uint256 remainingDebt = userDebt[user] > stbAmount ? userDebt[user] - stbAmount : 0;
        if (remainingDebt > 0) {
            uint256 remainingCollateral = userCollateralBalance - collateralToReturn;
            uint256 stbPrice = oracle.getPrice(address(stbToken));
            uint256 collateralPrice = oracle.getPrice(collateralToken);
            uint256 collateralDecimals = collateralToken == address(0) ? 18 : ERC20(collateralToken).decimals();
            uint256 remainingCollateralValue = (remainingCollateral * collateralPrice) / (10 ** collateralDecimals);
            uint256 remainingSTBValue = (remainingDebt * stbPrice) / 1e18;
            uint256 remainingRatio = remainingSTBValue > 0
                ? (remainingCollateralValue * 10000) / remainingSTBValue
                : type(uint256).max;
            require(remainingRatio >= MIN_COLLATERAL_RATIO,
                "ProtocolEngine: redemption would break min collateral ratio");
        }

        // If full debt repayment, return ALL collateral
        if (remainingDebt == 0) {
            collateralToReturn = userCollateralBalance;
        }

        // Calculate and deduct redemption fee
        uint256 fee = (stbAmount * redemptionFee) / 10000;
        uint256 stbToBurn = stbAmount - fee;

        // Burn STB from user
        stbToken.burn(user, stbToBurn);
        if (fee > 0) {
            uint256 stakerFee = (fee * 80) / 100;
            uint256 ownerFee = fee - stakerFee;
            stbToken.burn(user, stakerFee);
            stbToken.mint(treasury, stakerFee);
            if (ownerFee > 0) {
                stbToken.burn(user, ownerFee);
                stbToken.mint(owner(), ownerFee);
                totalOwnerFees += ownerFee;
            }
        }

        // Repay rescue lien first, remainder goes to user
        uint256 lienToRepay = rescueLien[user][collateralToken];
        if (lienToRepay > collateralToReturn) {
            lienToRepay = collateralToReturn;
        }
        uint256 userCollateralReturn = collateralToReturn - lienToRepay;

        // Return collateral to the user
        if (collateralToken == address(0)) {
            vault.withdrawETH(user, collateralToReturn);
            if (lienToRepay > 0) {
                rescueLien[user][collateralToken] -= lienToRepay;
                (bool sentOwner, ) = payable(owner()).call{value: lienToRepay}("");
                require(sentOwner, "ProtocolEngine: ETH lien repay failed");
                emit RescueRecovered(user, collateralToken, lienToRepay);
            }
            if (userCollateralReturn > 0) {
                (bool sent, ) = payable(user).call{value: userCollateralReturn}("");
                require(sent, "ProtocolEngine: ETH refund failed");
            }
        } else {
            require(isCollateralSupported[collateralToken], "ProtocolEngine: collateral not supported");
            vault.withdrawCollateral(user, collateralToken, collateralToReturn);
            if (lienToRepay > 0) {
                rescueLien[user][collateralToken] -= lienToRepay;
                IERC20(collateralToken).safeTransfer(owner(), lienToRepay);
                emit RescueRecovered(user, collateralToken, lienToRepay);
            }
            if (userCollateralReturn > 0) {
                IERC20(collateralToken).safeTransfer(user, userCollateralReturn);
            }
        }

        // Return GOV tokens to user
        if (govToReturn > 0) {
            if (govStakingContract != address(0)) {
                IGOVStaking(govStakingContract).unstake(user, govToReturn);
            } else {
                govToken.transfer(user, govToReturn);
            }
        }

        // Reduce user debt
        userDebt[user] -= stbAmount;
        if (totalStbDebtByCollateral[collateralToken] >= stbAmount) {
            totalStbDebtByCollateral[collateralToken] -= stbAmount;
        } else {
            totalStbDebtByCollateral[collateralToken] = 0;
        }

        emit GuardianRedeem(user, msg.sender, stbAmount, collateralToReturn, collateralToken);
    }

    // ---------- Auto-liquidation ----------

    /**
     * @dev Protocol-internal liquidation. Burns user's STB debt directly,
     *      seizes ETH collateral, swaps ETH → USDC via SwapRouter,
     *      and sends USDC to the treasury. No third-party liquidator needed.
     * @param user Address of the user to liquidate
     */
    function autoLiquidate(address user) external onlyOwner nonReentrant whenNotPaused {
        require(swapRouter != address(0), "autoLiquidate: swapRouter not set");

        (bool liquidatable, ) = checkLiquidatable(user);
        require(liquidatable, "autoLiquidate: user not liquidatable");

        uint256 userSTBDebt = userDebt[user];
        uint256 stbToBurn = (userSTBDebt * maxLiquidationRatio) / 10000;
        require(stbToBurn >= minLiquidationAmount, "autoLiquidate: below min amount");

        // Find USDC collateral address
        address usdc = _findUSDCCollateral();
        require(usdc != address(0), "autoLiquidate: USDC collateral not found");

        // Calculate ETH to seize (1:1 value, no bonus since protocol-internal)
        uint256 stbPrice = oracle.getPrice(address(stbToken));
        uint256 ethPrice = oracle.getPrice(address(0));
        uint256 stbValue = (stbToBurn * stbPrice) / 1e18;
        uint256 ethToSeize = (stbValue * 1e18) / ethPrice;

        // Cap at user's actual ETH collateral
        uint256 userEthBalance = vault.getUserCollateralBalance(user, address(0));
        if (ethToSeize > userEthBalance) {
            ethToSeize = userEthBalance;
        }
        require(ethToSeize > 0, "autoLiquidate: no ETH collateral");

        // Burn STB debt directly (ProtocolEngine has burn authority)
        stbToken.burn(user, stbToBurn);
        userDebt[user] -= stbToBurn;
        if (totalStbDebtByCollateral[address(0)] >= stbToBurn) {
            totalStbDebtByCollateral[address(0)] -= stbToBurn;
        } else {
            totalStbDebtByCollateral[address(0)] = 0;
        }

        // Seize ETH from vault
        vault.withdrawETH(user, ethToSeize);

        // Swap ETH → USDC via SwapRouter (with slippage protection)
        uint256 usdcPrice = oracle.getPrice(usdc);
        uint256 expectedUsdc = (ethToSeize * ethPrice * 1e6) / (1e18 * usdcPrice);
        uint256 amountOutMin = (expectedUsdc * 95) / 100; // 5% slippage tolerance

        uint256 usdcBefore = IERC20(usdc).balanceOf(address(this));
        (bool swapOk, ) = swapRouter.call{value: ethToSeize}(
            abi.encodeWithSignature(
                "swapExactTokensForTokens(address,address,uint256,uint256,uint256)",
                address(0), usdc, ethToSeize, amountOutMin, block.timestamp + 300
            )
        );
        require(swapOk, "autoLiquidate: swap failed");
        uint256 usdcAfter = IERC20(usdc).balanceOf(address(this));
        uint256 usdcReceived = usdcAfter - usdcBefore;

        // Send USDC to treasury
        IERC20(usdc).safeTransfer(treasury, usdcReceived);

        // Record behavior score: liquidation penalty -40
        if (address(didRegistry) != address(0)) {
            didRegistry.recordBehavior(user, -40);
        }

        emit AutoLiquidation(user, stbToBurn, ethToSeize, usdcReceived);
    }

    /**
     * @dev Find a USDC-like collateral (6 decimals, non-zero address) from supported list.
     */
    function _findUSDCCollateral() internal view returns (address) {
        for (uint256 i = 0; i < supportedCollaterals.length; i++) {
            address c = supportedCollaterals[i];
            if (c != address(0)) {
                try ERC20(c).decimals() returns (uint8 d) {
                    if (d == 6) return c;
                } catch {}
            }
        }
        // Fallback: first non-zero collateral
        for (uint256 i = 0; i < supportedCollaterals.length; i++) {
            if (supportedCollaterals[i] != address(0)) return supportedCollaterals[i];
        }
        return address(0);
    }

    /**
     * @dev Allow contract to receive ETH
     */
    receive() external payable {}
}
