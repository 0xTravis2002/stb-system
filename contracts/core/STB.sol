// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title STB Stablecoin
 * @dev ERC20 stablecoin token with minting and burning capabilities
 * Only the ProtocolEngine contract can mint and burn tokens
 */
contract STB is ERC20, Ownable {
    // Address of the ProtocolEngine contract
    address public protocolEngine;

    // Events
    event ProtocolEngineUpdated(address indexed oldEngine, address indexed newEngine);

    /**
     * @dev Constructor to initialize the STB token
     * @param initialOwner Address of the initial owner
     */
    constructor(address initialOwner) ERC20("Stablecoin", "STB") Ownable(initialOwner) {}

    /**
     * @dev Modifier to restrict access to only the ProtocolEngine
     */
    modifier onlyProtocolEngine() {
        require(msg.sender == protocolEngine, "STB: caller is not the protocol engine");
        _;
    }

    /**
     * @dev Set the ProtocolEngine contract address
     * @param _protocolEngine Address of the ProtocolEngine contract
     */
    function setProtocolEngine(address _protocolEngine) external onlyOwner {
        require(_protocolEngine != address(0), "STB: invalid protocol engine address");
        address oldEngine = protocolEngine;
        protocolEngine = _protocolEngine;
        emit ProtocolEngineUpdated(oldEngine, _protocolEngine);
    }

    /**
     * @dev Mint new STB tokens
     * @param to Address to receive the minted tokens
     * @param amount Amount of tokens to mint
     */
    function mint(address to, uint256 amount) external onlyProtocolEngine {
        _mint(to, amount);
    }

    /**
     * @dev Burn STB tokens
     * @param from Address to burn tokens from
     * @param amount Amount of tokens to burn
     */
    function burn(address from, uint256 amount) external onlyProtocolEngine {
        _burn(from, amount);
    }

    /**
     * @dev Returns the number of decimals used by the token
     */
    function decimals() public pure override returns (uint8) {
        return 18;
    }
}
