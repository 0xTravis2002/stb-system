// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IUniswapV3Factory {
    function getPool(address token0, address token1, uint24 fee) external view returns (address pool);
}

interface IUniswapV3Pool {
    function swap(
        address recipient,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 sqrtPriceLimitX96,
        bytes calldata data
    ) external returns (int256 amount0, int256 amount1);

    function token0() external view returns (address);
    function token1() external view returns (address);
    function fee() external view returns (uint24);
    function slot0() external view returns (
        uint160 sqrtPriceX96,
        int24 tick,
        uint16 observationIndex,
        uint16 observationCardinality,
        uint16 observationCardinalityNext,
        uint8 feeProtocol,
        bool unlocked
    );
}

interface IWETH is IERC20 {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

/**
 * @title SwapRouter
 * @notice Uniswap V3集成路由合约 - 直接与Uniswap V3池交互，支持ETH/USDC/STB转换
 * @dev 绕过SwapRouter02，直接调用pool.swap()，实现更稳定的代币交换
 */
contract SwapRouter is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // Uniswap V3 Factory
    IUniswapV3Factory public immutable factory;

    // Token addresses
    address public immutable WETH;
    address public immutable USDC;
    address public immutable STB;

    // 交易路径缓存
    mapping(address => mapping(address => address[])) public optimalPaths;

    // 池费率缓存
    mapping(address => mapping(address => uint24)) public pathFees;
    uint24 public constant DEFAULT_FEE = 3000;
    uint256 private constant Q96 = 0x1000000000000000000000000; // 2^96

    // 已验证的池子白名单（防止回调攻击）
    mapping(address => bool) public verifiedPools;

    // 事件
    event Swap(
        address indexed sender,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        address[] path
    );

    event PathUpdated(
        address indexed tokenIn,
        address indexed tokenOut,
        address[] path
    );

    constructor(
        address _factory,
        address _WETH,
        address _USDC,
        address _STB
    ) Ownable(msg.sender) {
        require(_factory != address(0), "Invalid factory address");
        require(_WETH != address(0), "Invalid WETH address");
        require(_USDC != address(0), "Invalid USDC address");
        require(_STB != address(0), "Invalid STB address");

        factory = IUniswapV3Factory(_factory);
        WETH = _WETH;
        USDC = _USDC;
        STB = _STB;

        _initializePaths();
    }

    /**
     * @notice 初始化基础交易路径
     */
    function _initializePaths() internal {
        // ETH ↔ USDC
        optimalPaths[address(0)][USDC] = [WETH, USDC];
        optimalPaths[USDC][address(0)] = [USDC, WETH];
        pathFees[address(0)][USDC] = 500;
        pathFees[USDC][address(0)] = 500;

        // ETH ↔ STB (via WETH -> USDC -> STB)
        optimalPaths[address(0)][STB] = [WETH, USDC, STB];
        optimalPaths[STB][address(0)] = [STB, USDC, WETH];
        pathFees[address(0)][STB] = 3000;
        pathFees[STB][address(0)] = 3000;

        // USDC ↔ STB
        optimalPaths[USDC][STB] = [USDC, STB];
        optimalPaths[STB][USDC] = [STB, USDC];
        pathFees[USDC][STB] = 3000;
        pathFees[STB][USDC] = 3000;

        // Intermediate hop fees
        pathFees[USDC][WETH] = 500;
        pathFees[WETH][USDC] = 500;
        pathFees[USDC][STB] = 3000;
        pathFees[STB][USDC] = 3000;
    }

    /**
     * @notice 获取或计算池子地址
     */
    function _getPool(address _tokenA, address _tokenB, uint24 _fee) internal view returns (address pool) {
        (address token0, address token1) = _tokenA < _tokenB ? (_tokenA, _tokenB) : (_tokenB, _tokenA);
        pool = factory.getPool(token0, token1, _fee);
        require(pool != address(0), "Pool does not exist");
    }

    /**
     * @notice 获取路径中两个代币之间的费率
     */
    function _getPairFee(address tokenA, address tokenB) internal view returns (uint24) {
        address a = tokenA == WETH ? address(0) : tokenA;
        address b = tokenB == WETH ? address(0) : tokenB;
        uint24 fee = pathFees[a][b];
        if (fee > 0) return fee;
        fee = pathFees[b][a];
        if (fee > 0) return fee;
        fee = pathFees[tokenA][tokenB];
        if (fee > 0) return fee;
        fee = pathFees[tokenB][tokenA];
        return fee > 0 ? fee : DEFAULT_FEE;
    }

    /**
     * @notice 验证并缓存池子地址
     */
    function verifyPool(address tokenA, address tokenB, uint24 fee) external returns (address pool) {
        pool = _getPool(tokenA, tokenB, fee);
        verifiedPools[pool] = true;
    }

    /**
     * @notice Uniswap V3 swap callback — 向池子支付输入代币
     */
    function uniswapV3SwapCallback(
        int256 amount0Delta,
        int256 amount1Delta,
        bytes calldata data
    ) external {
        require(verifiedPools[msg.sender], "Swap: unauthorized callback");

        // Positive delta = pool received this token, we must pay it back
        if (amount0Delta > 0) {
            IERC20(IUniswapV3Pool(msg.sender).token0()).safeTransfer(msg.sender, uint256(amount0Delta));
        } else if (amount1Delta > 0) {
            IERC20(IUniswapV3Pool(msg.sender).token1()).safeTransfer(msg.sender, uint256(amount1Delta));
        } else {
            revert("Swap: zero amount delta");
        }
    }

    /**
     * @notice 获取最优交易路径
     */
    function getOptimalPath(address tokenIn, address tokenOut) external view returns (address[] memory path) {
        return optimalPaths[tokenIn][tokenOut];
    }

    /**
     * @notice 获取交易报价（基于池子当前价格的近似值）
     */
    function getQuote(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) external view returns (uint256 amountOut, uint160 sqrtPriceLimitX96) {
        address[] memory path = optimalPaths[tokenIn][tokenOut];
        require(path.length >= 2, "No path available");

        address actualTokenIn = tokenIn == address(0) ? WETH : tokenIn;
        address actualTokenOut = tokenOut == address(0) ? WETH : tokenOut;

        if (path.length == 2) {
            uint24 fee = _getPairFee(actualTokenIn, actualTokenOut);
            address pool = _getPool(actualTokenIn, actualTokenOut, fee);
            (uint160 sqrtPriceX96, , , , , , ) = IUniswapV3Pool(pool).slot0();
            amountOut = _computeQuote(actualTokenIn, actualTokenOut, amountIn, sqrtPriceX96, fee);
        } else {
            // 多跳：逐跳计算
            uint256 currentAmount = amountIn;
            address currentToken = actualTokenIn;
            for (uint256 i = 0; i < path.length - 1; i++) {
                address hopOut = (i == path.length - 2) ? actualTokenOut : path[i + 1];
                if (hopOut == address(0)) hopOut = WETH;
                uint24 fee = _getPairFee(currentToken, hopOut);
                address pool = _getPool(currentToken, hopOut, fee);
                (uint160 sqrtPriceX96, , , , , , ) = IUniswapV3Pool(pool).slot0();
                currentAmount = _computeQuote(currentToken, hopOut, currentAmount, sqrtPriceX96, fee);
                currentToken = hopOut;
            }
            amountOut = currentAmount;
        }

        return (amountOut, 0);
    }

    /**
     * @dev 基于sqrtPriceX96计算报价
     */
    function _computeQuote(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint160 sqrtPriceX96,
        uint24 fee
    ) internal pure returns (uint256) {
        bool zeroForOne = tokenIn < tokenOut;
        uint256 sqrtP = uint256(sqrtPriceX96);

        uint256 amountOut;
        if (zeroForOne) {
            // amount1 = amount0 * P = amount0 * (sqrtP/Q96)^2
            // Split into two steps to avoid uint256 overflow
            uint256 intermediate = (amountIn * sqrtP) / Q96;
            amountOut = (intermediate * sqrtP) / Q96;
        } else {
            // amount0 = amount1 / P = amount1 / (sqrtP/Q96)^2
            uint256 intermediate = (amountIn * Q96) / sqrtP;
            amountOut = (intermediate * Q96) / sqrtP;
        }

        amountOut = amountOut * (1000000 - fee) / 1000000;

        return amountOut;
    }

    /**
     * @notice 设置最优交易路径（仅owner）
     */
    function setOptimalPath(
        address tokenIn,
        address tokenOut,
        address[] calldata path,
        uint24 fee
    ) external onlyOwner {
        require(path.length >= 2, "Path must have at least 2 tokens");
        optimalPaths[tokenIn][tokenOut] = path;
        pathFees[tokenIn][tokenOut] = fee;
        emit PathUpdated(tokenIn, tokenOut, path);
    }

    /**
     * @notice 执行代币交换（直接与Uniswap V3池交互）
     * @param tokenIn 输入代币地址（address(0)表示ETH）
     * @param tokenOut 输出代币地址（address(0)表示ETH）
     * @param amountIn 输入数量
     * @param amountOutMin 最小输出数量（滑点保护）
     * @param deadline 交易截止时间
     */
    function swapExactTokensForTokens(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOutMin,
        uint256 deadline
    ) external payable nonReentrant returns (uint256 amountOut) {
        require(deadline > block.timestamp, "Transaction expired");
        require(amountIn > 0, "Amount must be greater than 0");

        address[] memory path = optimalPaths[tokenIn][tokenOut];
        require(path.length >= 2, "No path available");

        bool isETHIn = tokenIn == address(0);
        bool isETHOut = tokenOut == address(0);

        address actualTokenIn = isETHIn ? WETH : tokenIn;
        address actualTokenOut = isETHOut ? WETH : tokenOut;

        // Step 1: 从用户处接收输入代币
        if (isETHIn) {
            require(msg.value == amountIn, "Incorrect ETH amount");
            IWETH(WETH).deposit{value: amountIn}();
        } else {
            IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        }

        // Step 2: 执行交换
        if (path.length == 2) {
            // 单跳交换
            uint24 swapFee = _getPairFee(actualTokenIn, actualTokenOut);
            amountOut = _singleHopSwap(actualTokenIn, actualTokenOut, swapFee, amountIn, amountOutMin, deadline);
        } else {
            // 多跳交换
            amountOut = _multiHopSwap(path, amountIn, amountOutMin, deadline, actualTokenIn, actualTokenOut);
        }

        // Step 3: 输出代币发送给用户
        if (isETHOut) {
            IWETH(WETH).withdraw(amountOut);
            (bool sent, ) = payable(msg.sender).call{value: amountOut}("");
            require(sent, "ETH transfer failed");
        } else {
            IERC20(tokenOut).safeTransfer(msg.sender, amountOut);
        }

        emit Swap(msg.sender, tokenIn, tokenOut, amountIn, amountOut, path);
    }

    /**
     * @notice 单跳交换：直接调用池子的swap函数
     */
    function _singleHopSwap(
        address tokenIn,
        address tokenOut,
        uint24 fee,
        uint256 amountIn,
        uint256 amountOutMin,
        uint256 deadline
    ) internal returns (uint256 amountOut) {
        require(deadline > block.timestamp, "Transaction expired");
        address pool = _getPool(tokenIn, tokenOut, fee);

        // 如果池子未验证，自动添加到白名单
        if (!verifiedPools[pool]) {
            verifiedPools[pool] = true;
        }

        bool zeroForOne = tokenIn < tokenOut;

        // sqrtPriceLimitX96: must be on correct side of current price
        // MIN_SQRT_RATIO + 1 (for zeroForOne) or MAX_SQRT_RATIO - 1 (for oneForZero)
        uint160 sqrtPriceLimitX96 = zeroForOne
            ? 4295128740               // just above MIN_SQRT_RATIO
            : 1461446703485210103287273052203988822378723970341; // just below MAX_SQRT_RATIO

        uint256 balanceBefore = IERC20(tokenOut).balanceOf(address(this));

        IUniswapV3Pool(pool).swap(
            address(this),
            zeroForOne,
            int256(amountIn),
            sqrtPriceLimitX96,
            "" // callback data (unused)
        );

        uint256 balanceAfter = IERC20(tokenOut).balanceOf(address(this));
        amountOut = balanceAfter - balanceBefore;
        require(amountOut >= amountOutMin, "Insufficient output amount");
    }

    /**
     * @notice 多跳交换：依次通过多个池子
     */
    function _multiHopSwap(
        address[] memory path,
        uint256 amountIn,
        uint256 amountOutMin,
        uint256 deadline,
        address actualTokenIn,
        address actualTokenOut
    ) internal returns (uint256 amountOut) {
        require(deadline > block.timestamp, "Transaction expired");
        uint256 currentAmount = amountIn;
        address currentToken = actualTokenIn;

        for (uint256 i = 0; i < path.length - 1; i++) {
            address hopOut = (i == path.length - 2) ? actualTokenOut : path[i + 1];
            uint24 hopFee = _getPairFee(currentToken, hopOut);
            address pool = _getPool(currentToken, hopOut, hopFee);

            if (!verifiedPools[pool]) {
                verifiedPools[pool] = true;
            }

            bool zeroForOne = currentToken < hopOut;
            uint160 sqrtPriceLimitX96_MH = zeroForOne
                ? 4295128740
                : 1461446703485210103287273052203988822378723970341;
            uint256 balanceBefore = IERC20(hopOut).balanceOf(address(this));

            IUniswapV3Pool(pool).swap(
                address(this),
                zeroForOne,
                int256(currentAmount),
                sqrtPriceLimitX96_MH,
                ""
            );

            uint256 balanceAfter = IERC20(hopOut).balanceOf(address(this));
            currentAmount = balanceAfter - balanceBefore;
            currentToken = hopOut;
        }

        amountOut = currentAmount;
        require(amountOut >= amountOutMin, "Insufficient output amount");
    }

    /**
     * @notice 紧急提取代币（仅owner）
     */
    function emergencyWithdraw(address token, uint256 amount) external onlyOwner {
        if (token == address(0)) {
            payable(owner()).transfer(amount);
        } else {
            IERC20(token).transfer(owner(), amount);
        }
    }

    /**
     * @notice 获取合约中的代币余额
     */
    function getTokenBalance(address token) external view returns (uint256) {
        if (token == address(0)) {
            return address(this).balance;
        } else {
            return IERC20(token).balanceOf(address(this));
        }
    }

    receive() external payable {}
}
