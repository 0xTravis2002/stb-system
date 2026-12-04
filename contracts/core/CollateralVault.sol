// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title CollateralVault
 * @dev Vault for managing collateral assets (USDC, ETH, etc.)
 * Only the ProtocolEngine can deposit and withdraw collateral
 */
contract CollateralVault is Ownable {
    using SafeERC20 for IERC20;

    // Address of the ProtocolEngine contract
    address public protocolEngine;

    // Governance address (Governor contract)
    address public governor;

    // Mapping of supported collateral tokens
    mapping(address => bool) public supportedCollaterals;

    // Mapping of collateral balances for each user
    mapping(address => mapping(address => uint256)) public userCollateralBalances;

    // Total collateral balance for each token
    mapping(address => uint256) public totalCollateralBalances;

    // Total user collateral balance for each token (sum of all user balances)
    mapping(address => uint256) public totalUserCollateralBalances;

    // Owner's personal deposit tracking — owner can only withdraw what they deposited
    mapping(address => uint256) public ownerDepositedBalances;

    // Events
    event ProtocolEngineUpdated(address indexed oldEngine, address indexed newEngine);
    event CollateralSupported(address indexed collateral, bool supported);
    event CollateralDeposited(address indexed user, address indexed collateral, uint256 amount);
    event CollateralWithdrawn(address indexed user, address indexed collateral, uint256 amount);
    event ETHDeposited(address indexed user, uint256 amount);
    event ETHWithdrawn(address indexed user, uint256 amount);

    /**
     * @dev Constructor
     * @param initialOwner Address of the initial owner
     */
    constructor(address initialOwner) Ownable(initialOwner) {}

    /**
     * @dev Modifier to restrict access to only the ProtocolEngine
     */
    modifier onlyProtocolEngine() {
        require(msg.sender == protocolEngine, "CollateralVault: caller is not the protocol engine");
        _;
    }

    /**
     * @dev Set the ProtocolEngine contract address
     * @param _protocolEngine Address of the ProtocolEngine contract
     */
    function setProtocolEngine(address _protocolEngine) external onlyOwner {
        require(_protocolEngine != address(0), "CollateralVault: invalid protocol engine address");
        address oldEngine = protocolEngine;
        protocolEngine = _protocolEngine;
        emit ProtocolEngineUpdated(oldEngine, _protocolEngine);
    }

    /**
     * @dev Set the Governor contract address
     * @param _governor Address of the Governor contract
     */
    function setGovernor(address _governor) external onlyOwner {
        require(_governor != address(0), "CollateralVault: invalid governor address");
        governor = _governor;
    }

    /**
     * @dev Add or remove a supported collateral token
     * @param collateral Address of the collateral token
     * @param supported Whether the collateral is supported
     */
    function setSupportedCollateral(address collateral, bool supported) external onlyOwner {
        supportedCollaterals[collateral] = supported;
        emit CollateralSupported(collateral, supported);
    }

    /**
     * @dev Approve ProtocolEngine to spend collateral tokens
     * @param collateral Address of the collateral token
     * @param spender Address to approve (usually ProtocolEngine)
     * @param amount Amount to approve
     */
    function approve(address collateral, address spender, uint256 amount) external onlyOwner {
        IERC20(collateral).approve(spender, amount);
    }

    /**
     * @dev Owner-only deposit ERC20 collateral (for treasury management)
     * @param collateral Address of the collateral token
     * @param amount Amount to deposit
     */
    function ownerDepositCollateral(address collateral, uint256 amount) external onlyOwner {
        require(supportedCollaterals[collateral], "CollateralVault: collateral not supported");
        require(amount > 0, "CollateralVault: amount must be greater than 0");

        // Transfer tokens from owner to vault
        IERC20(collateral).safeTransferFrom(msg.sender, address(this), amount);

        // Track owner's personal deposit + update total
        ownerDepositedBalances[collateral] += amount;
        totalCollateralBalances[collateral] += amount;

        emit CollateralDeposited(msg.sender, collateral, amount);
    }

    /**
     * @dev Owner-only withdraw ERC20 collateral (for treasury management)
     * @param collateral Address of the collateral token
     * @param amount Amount to withdraw
     */
    function ownerWithdrawCollateral(address collateral, uint256 amount) external onlyOwner {
        require(ownerDepositedBalances[collateral] >= amount, "CollateralVault: exceeds owner deposited amount");

        // Also ensure user redemptions are not affected
        uint256 remainingBalance = totalCollateralBalances[collateral] - amount;
        require(remainingBalance >= totalUserCollateralBalances[collateral], "CollateralVault: withdrawal would affect user redemptions");

        // Update balances
        ownerDepositedBalances[collateral] -= amount;
        totalCollateralBalances[collateral] -= amount;

        // Transfer tokens to owner
        IERC20(collateral).safeTransfer(msg.sender, amount);

        emit CollateralWithdrawn(msg.sender, collateral, amount);
    }

    /**
     * @dev Owner-only deposit ETH (for treasury management)
     */
    function ownerDepositETH() external payable onlyOwner {
        require(msg.value > 0, "CollateralVault: amount must be greater than 0");

        // Track owner's personal deposit + update total
        ownerDepositedBalances[address(0)] += msg.value;
        totalCollateralBalances[address(0)] += msg.value;

        emit ETHDeposited(msg.sender, msg.value);
    }

    /**
     * @dev Owner-only withdraw ETH (for treasury management)
     * @param amount Amount to withdraw
     */
    function ownerWithdrawETH(uint256 amount) external onlyOwner {
        require(ownerDepositedBalances[address(0)] >= amount, "CollateralVault: exceeds owner deposited amount");

        // Also ensure user redemptions are not affected
        uint256 remainingBalance = totalCollateralBalances[address(0)] - amount;
        require(remainingBalance >= totalUserCollateralBalances[address(0)], "CollateralVault: withdrawal would affect user redemptions");

        // Update balances
        ownerDepositedBalances[address(0)] -= amount;
        totalCollateralBalances[address(0)] -= amount;

        // Transfer ETH to owner
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "CollateralVault: ETH transfer failed");

        emit ETHWithdrawn(msg.sender, amount);
    }

    /**
     * @dev Deposit ERC20 collateral
     * @param user Address of the user
     * @param collateral Address of the collateral token
     * @param amount Amount to deposit
     */
    function depositCollateral(
        address user,
        address collateral,
        uint256 amount
    ) external onlyProtocolEngine {
        require(supportedCollaterals[collateral], "CollateralVault: collateral not supported");
        require(amount > 0, "CollateralVault: amount must be greater than 0");

        userCollateralBalances[user][collateral] += amount;
        totalCollateralBalances[collateral] += amount;
        totalUserCollateralBalances[collateral] += amount;

        emit CollateralDeposited(user, collateral, amount);
    }

    /**
     * @dev Withdraw ERC20 collateral
     * @param user Address of the user
     * @param collateral Address of the collateral token
     * @param amount Amount to withdraw
     */
    function withdrawCollateral(
        address user,
        address collateral,
        uint256 amount
    ) external onlyProtocolEngine {
        require(userCollateralBalances[user][collateral] >= amount, "CollateralVault: insufficient balance");

        userCollateralBalances[user][collateral] -= amount;
        totalCollateralBalances[collateral] -= amount;
        totalUserCollateralBalances[collateral] -= amount;

        // Transfer collateral to ProtocolEngine (caller)
        IERC20(collateral).safeTransfer(msg.sender, amount);

        emit CollateralWithdrawn(user, collateral, amount);
    }

    /**
     * @dev Deposit ETH collateral
     * @param user Address of the user
     */
    function depositETH(address user) external payable onlyProtocolEngine {
        require(msg.value > 0, "CollateralVault: amount must be greater than 0");

        userCollateralBalances[user][address(0)] += msg.value;
        totalCollateralBalances[address(0)] += msg.value;
        totalUserCollateralBalances[address(0)] += msg.value;

        emit ETHDeposited(user, msg.value);
    }

    /**
     * @dev Withdraw ETH collateral
     * @param user Address of the user
     * @param amount Amount to withdraw
     */
    function withdrawETH(address user, uint256 amount) external onlyProtocolEngine {
        require(userCollateralBalances[user][address(0)] >= amount, "CollateralVault: insufficient balance");

        userCollateralBalances[user][address(0)] -= amount;
        totalCollateralBalances[address(0)] -= amount;
        totalUserCollateralBalances[address(0)] -= amount;

        // Transfer ETH to ProtocolEngine which will then transfer to user
        (bool sent, ) = payable(msg.sender).call{value: amount}("");
        require(sent, "CollateralVault: ETH transfer failed");

        emit ETHWithdrawn(user, amount);
    }

    /**
     * @dev Get user's collateral balance
     * @param user Address of the user
     * @param collateral Address of the collateral token (address(0) for ETH)
     * @return balance User's collateral balance
     */
    function getUserCollateralBalance(
        address user,
        address collateral
    ) external view returns (uint256) {
        return userCollateralBalances[user][collateral];
    }

    /**
     * @dev Get total collateral balance
     * @param collateral Address of the collateral token (address(0) for ETH)
     * @return balance Total collateral balance
     */
    function getTotalCollateralBalance(address collateral) external view returns (uint256) {
        return totalCollateralBalances[collateral];
    }

    /**
     * @dev Allow contract to receive ETH
     */
    receive() external payable {}
}
