// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title GOV Governance Token
 * @dev ERC20 governance token
 * Used for protocol governance and as part of collateral mechanism
 */
contract GOV is ERC20, Ownable {
    // Address of the ProtocolEngine contract
    address public protocolEngine;

    // Address of the Governor contract
    address public governor;

    // Address of the DID Registry contract
    address public didRegistry;

    // Events
    event ProtocolEngineUpdated(address indexed oldEngine, address indexed newEngine);
    event GovernorUpdated(address indexed oldGovernor, address indexed newGovernor);
    event DIDRegistryUpdated(address indexed oldRegistry, address indexed newRegistry);

    /**
     * @dev Constructor to initialize the GOV token
     * @param initialOwner Address of the initial owner
     * @param initialSupply Initial supply of GOV tokens to mint to the owner
     */
    constructor(
        address initialOwner,
        uint256 initialSupply
    ) ERC20("Governance Token", "GOV") Ownable(initialOwner) {
        // Mint initial supply to the owner
        _mint(initialOwner, initialSupply);
    }

    /**
     * @dev Modifier to restrict access to only the ProtocolEngine
     */
    modifier onlyProtocolEngine() {
        require(msg.sender == protocolEngine, "GOV: caller is not the protocol engine");
        _;
    }

    /**
     * @dev Set the ProtocolEngine contract address
     * @param _protocolEngine Address of the ProtocolEngine contract
     */
    function setProtocolEngine(address _protocolEngine) external onlyOwner {
        require(_protocolEngine != address(0), "GOV: invalid protocol engine address");
        address oldEngine = protocolEngine;
        protocolEngine = _protocolEngine;
        emit ProtocolEngineUpdated(oldEngine, _protocolEngine);
    }

    /**
     * @dev Set the Governor contract address
     * @param _governor Address of the Governor contract
     */
    function setGovernor(address _governor) external onlyOwner {
        require(_governor != address(0), "GOV: invalid governor address");
        address oldGovernor = governor;
        governor = _governor;
        emit GovernorUpdated(oldGovernor, _governor);
    }

    /**
     * @dev Mint new GOV tokens (only by ProtocolEngine)
     * @param to Address to receive the minted tokens
     * @param amount Amount of tokens to mint
     */
    function mint(address to, uint256 amount) external onlyProtocolEngine {
        _mint(to, amount);
    }

    /**
     * @dev Burn GOV tokens (only by ProtocolEngine)
     * @param from Address to burn tokens from
     * @param amount Amount of tokens to burn
     */
    function burn(address from, uint256 amount) external onlyProtocolEngine {
        _burn(from, amount);
    }

    /**
     * @dev Set DID Registry contract address
     * @param _didRegistry Address of DID Registry contract
     */
    function setDIDRegistry(address _didRegistry) external onlyOwner {
        require(_didRegistry != address(0), "GOV: invalid DID registry address");
        address oldRegistry = didRegistry;
        didRegistry = _didRegistry;
        emit DIDRegistryUpdated(oldRegistry, _didRegistry);
    }

    /**
     * @dev Returns the number of decimals used by the token
     */
    function decimals() public pure override returns (uint8) {
        return 18;
    }
}
