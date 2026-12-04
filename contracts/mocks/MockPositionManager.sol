// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title MockPositionManager
 * @dev Minimal mock of Uniswap V3 NonfungiblePositionManager for testing LiquidityMining.
 *      Supports minting a position, ownerOf, positions, and safeTransferFrom.
 */
contract MockPositionManager {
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

    mapping(uint256 => Position) public positions;
    mapping(uint256 => address) private _owners;
    uint256 public nextTokenId = 1;

    function mint(
        address owner,
        address token0,
        address token1,
        uint24 fee,
        uint128 liquidity
    ) external returns (uint256 tokenId) {
        tokenId = nextTokenId++;
        _owners[tokenId] = owner;
        positions[tokenId] = Position({
            nonce: 0,
            operator: address(0),
            token0: token0,
            token1: token1,
            fee: fee,
            tickLower: -600,
            tickUpper: 600,
            liquidity: liquidity,
            feeGrowthInside0LastX128: 0,
            feeGrowthInside1LastX128: 0,
            tokensOwed0: 0,
            tokensOwed1: 0
        });
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        return _owners[tokenId];
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) external {
        require(_owners[tokenId] == from, "not owner");
        _owners[tokenId] = to;
        positions[tokenId].operator = address(0);
    }
}
