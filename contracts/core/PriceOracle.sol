// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title PriceOracle
 * @dev Simple price oracle for testing and development
 * In production, this should be replaced with Chainlink or other decentralized oracle
 */
contract PriceOracle is Ownable {
    // Price mappings (price in USD with 8 decimals, e.g., 1.00000000 = 1 USD)
    mapping(address => uint256) public prices;

    // Events
    event PriceUpdated(address indexed token, uint256 oldPrice, uint256 newPrice);

    /**
     * @dev Constructor
     * @param initialOwner Address of the initial owner
     */
    constructor(address initialOwner) Ownable(initialOwner) {}

    /**
     * @dev Set the price for a token
     * @param token Address of the token
     * @param price Price in USD with 8 decimals
     */
    function setPrice(address token, uint256 price) external onlyOwner {
        uint256 oldPrice = prices[token];
        prices[token] = price;
        emit PriceUpdated(token, oldPrice, price);
    }

    /**
     * @dev Batch set prices for multiple tokens
     * @param tokens Array of token addresses
     * @param _prices Array of prices
     */
    function setPrices(address[] calldata tokens, uint256[] calldata _prices) external onlyOwner {
        require(tokens.length == _prices.length, "PriceOracle: length mismatch");
        for (uint256 i = 0; i < tokens.length; i++) {
            uint256 oldPrice = prices[tokens[i]];
            prices[tokens[i]] = _prices[i];
            emit PriceUpdated(tokens[i], oldPrice, _prices[i]);
        }
    }

    /**
     * @dev Get the price of a token
     * @param token Address of the token
     * @return price Price in USD with 8 decimals
     */
    function getPrice(address token) external view returns (uint256) {
        uint256 price = prices[token];
        require(price > 0, "PriceOracle: price not set");
        return price;
    }

    /**
     * @dev Get the value of an amount of tokens in USD
     * @param token Address of the token
     * @param amount Amount of tokens
     * @param tokenDecimals Decimals of the token
     * @return value Value in USD with 8 decimals
     */
    function getValue(
        address token,
        uint256 amount,
        uint8 tokenDecimals
    ) external view returns (uint256) {
        uint256 price = prices[token];
        require(price > 0, "PriceOracle: price not set");
        
        // Calculate value: (amount * price) / (10 ** tokenDecimals)
        return (amount * price) / (10 ** tokenDecimals);
    }
}
