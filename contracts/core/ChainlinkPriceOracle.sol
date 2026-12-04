// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "../interfaces/AggregatorV3Interface.sol";

/**
 * @title ChainlinkPriceOracle
 * @dev Price oracle using Chainlink Price Feeds
 * Provides real-time price data from Chainlink decentralized oracle network
 */
contract ChainlinkPriceOracle is Ownable {
    // Mapping of token addresses to their Chainlink price feed addresses
    mapping(address => AggregatorV3Interface) public priceFeeds;

    // Maximum price staleness in seconds (default: 1 hour)
    uint256 public maxPriceStaleness;

    // Events
    event PriceFeedAdded(address indexed token, address indexed feed);
    event PriceFeedRemoved(address indexed token);
    event MaxPriceStalenessUpdated(uint256 oldStaleness, uint256 newStaleness);

    /**
     * @dev Constructor
     * @param initialOwner Address of the initial owner
     * @param _maxPriceStaleness Maximum allowed price staleness in seconds
     */
    constructor(address initialOwner, uint256 _maxPriceStaleness) Ownable(initialOwner) {
        maxPriceStaleness = _maxPriceStaleness;
    }

    /**
     * @dev Add a price feed for a token
     * @param token Address of the token (use address(0) for native ETH)
     * @param feed Address of the Chainlink price feed
     */
    function addPriceFeed(address token, address feed) external onlyOwner {
        require(feed != address(0), "ChainlinkPriceOracle: invalid feed address");
        require(address(priceFeeds[token]) == address(0), "ChainlinkPriceOracle: feed already exists");

        priceFeeds[token] = AggregatorV3Interface(feed);
        emit PriceFeedAdded(token, feed);
    }

    /**
     * @dev Remove a price feed for a token
     * @param token Address of the token
     */
    function removePriceFeed(address token) external onlyOwner {
        require(address(priceFeeds[token]) != address(0), "ChainlinkPriceOracle: feed does not exist");

        delete priceFeeds[token];
        emit PriceFeedRemoved(token);
    }

    /**
     * @dev Update maximum price staleness
     * @param _maxPriceStaleness New maximum staleness in seconds
     */
    function setMaxPriceStaleness(uint256 _maxPriceStaleness) external onlyOwner {
        uint256 oldStaleness = maxPriceStaleness;
        maxPriceStaleness = _maxPriceStaleness;
        emit MaxPriceStalenessUpdated(oldStaleness, _maxPriceStaleness);
    }

    /**
     * @dev Get the price of a token from Chainlink
     * @param token Address of the token
     * @return price Price in USD with 8 decimals
     */
    function getPrice(address token) public view returns (uint256) {
        AggregatorV3Interface feed = priceFeeds[token];
        require(address(feed) != address(0), "ChainlinkPriceOracle: price feed not found");

        (
            uint80 roundId,
            int256 price,
            ,
            uint256 updatedAt,
            uint80 answeredInRound
        ) = feed.latestRoundData();

        require(price > 0, "ChainlinkPriceOracle: invalid price");
        require(updatedAt > 0, "ChainlinkPriceOracle: invalid timestamp");
        require(answeredInRound >= roundId, "ChainlinkPriceOracle: stale round");
        require(block.timestamp - updatedAt <= maxPriceStaleness, "ChainlinkPriceOracle: price too stale");

        return uint256(price);
    }

    /**
     * @dev Get the price with timestamp information
     * @param token Address of the token
     * @return price Price in USD with 8 decimals
     * @return timestamp Timestamp of the price update
     */
    function getPriceWithTimestamp(address token) external view returns (uint256, uint256) {
        AggregatorV3Interface feed = priceFeeds[token];
        require(address(feed) != address(0), "ChainlinkPriceOracle: price feed not found");

        (
            uint80 roundId,
            int256 price,
            ,
            uint256 updatedAt,
            uint80 answeredInRound
        ) = feed.latestRoundData();

        require(price > 0, "ChainlinkPriceOracle: invalid price");
        require(updatedAt > 0, "ChainlinkPriceOracle: invalid timestamp");
        require(answeredInRound >= roundId, "ChainlinkPriceOracle: stale round");
        require(block.timestamp - updatedAt <= maxPriceStaleness, "ChainlinkPriceOracle: price too stale");

        return (uint256(price), updatedAt);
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
        uint256 price = getPrice(token);
        
        // Calculate value: (amount * price) / (10 ** tokenDecimals)
        return (amount * price) / (10 ** tokenDecimals);
    }

    /**
     * @dev Check if a price feed exists for a token
     * @param token Address of the token
     * @return exists True if price feed exists
     */
    function hasPriceFeed(address token) external view returns (bool) {
        return address(priceFeeds[token]) != address(0);
    }

    /**
     * @dev Get the latest round data for a token
     * @param token Address of the token
     * @return roundId Round ID
     * @return price Price
     * @return startedAt Round start timestamp
     * @return updatedAt Price update timestamp
     * @return answeredInRound Round answered in
     */
    function getLatestRoundData(address token) external view returns (
        uint80 roundId,
        int256 price,
        uint256 startedAt,
        uint256 updatedAt,
        uint80 answeredInRound
    ) {
        AggregatorV3Interface feed = priceFeeds[token];
        require(address(feed) != address(0), "ChainlinkPriceOracle: price feed not found");

        return feed.latestRoundData();
    }
}
