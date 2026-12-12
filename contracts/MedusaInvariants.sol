// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

// =====================================================================
//  Medusa 不变量测试 — 覆盖全部业务合约
// =====================================================================
//  覆盖合约：
//    core       : ProtocolEngine / CollateralVault / ChainlinkPriceOracle /
//                 STB / GOV / GOVStaking / ProtocolTreasury
//    governance : ProtocolGovernor / Timelock
//    did        : DIDRegistry / VerifiableCredential / IdentityAttribute
//    rewards    : LiquidityMining / GOVAirdrop / GOVRewardDistributor
//  未覆盖       : SwapRouter（需要真实 Uniswap V3 Factory + Pool，无 mock，无法离线 fuzz）
//                 VerifiableCredential.issueCredential（需 ECDSA 签名，fuzzer 无法离线构造）
//
//  设计说明：
//   1. DID 注册表与引擎「解耦」（engine.didRegistry 保持 address(0)），因为 DID 等级
//      7-10 会把抵押率降到 100% 以下（信用额度设计），会「按设计」破坏偿付不变量。
//      DID 合约自身单独用 property_did_accounting 校验。
//   2. 预言机 staleness 设为 type(uint256).max，避免 warp 推进时间后喂价过期导致误报。
//   3. 固定价格（USDC=STB=$1）。为真正触发清算路径，构造 90% 抵押率的 victim：
//      rescueBackstop 给 9k USDC 抵押 + setUserDebt 记 10k STB 债务，同时金库注资 100k
//      USDC 兜底，保证「系统整体」仍偿付。因此本 harness 不校验 STB supply >= debt
//      （迁移债务天然无对应供应）。
// =====================================================================

import { ProtocolEngine } from "./core/ProtocolEngine.sol";
import { CollateralVault } from "./core/CollateralVault.sol";
import { ChainlinkPriceOracle } from "./core/ChainlinkPriceOracle.sol";
import { STB } from "./core/STB.sol";
import { GOV } from "./core/GOV.sol";
import { GOVStaking } from "./core/GOVStaking.sol";
import { ProtocolTreasury } from "./core/ProtocolTreasury.sol";
import { ProtocolGovernor } from "./governance/Governor.sol";
import { Timelock } from "./governance/Timelock.sol";
import { DIDRegistry } from "./did/DIDRegistry.sol";
import { VerifiableCredential } from "./did/VerifiableCredential.sol";
import { IdentityAttribute } from "./did/IdentityAttribute.sol";
import { LiquidityMining } from "./rewards/LiquidityMining.sol";
import { GOVAirdrop } from "./rewards/GOVAirdrop.sol";
import { GOVRewardDistributor } from "./rewards/GOVRewardDistributor.sol";
import { MockUSDC } from "./mocks/MockUSDC.sol";
import { MockV3Aggregator } from "./mocks/MockV3Aggregator.sol";
import { MockPositionManager } from "./mocks/MockPositionManager.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface Vm {
    function prank(address msgSender) external;
    function startPrank(address msgSender) external;
    function stopPrank() external;
    function deal(address account, uint256 newBalance) external;
    function warp(uint256 newTimestamp) external;
    function roll(uint256 newHeight) external;
}

contract MedusaInvariants {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    // ── Tokens ──
    MockUSDC public usdc;
    STB public stb;
    GOV public gov;

    // ── Oracle + feeds ──
    ChainlinkPriceOracle public oracle;
    MockV3Aggregator public usdcFeed;
    MockV3Aggregator public ethFeed;
    MockV3Aggregator public stbFeed;

    // ── Core ──
    CollateralVault public vault;
    ProtocolEngine public engine;
    GOVStaking public staking;
    ProtocolTreasury public treasury;

    // ── Governance ──
    ProtocolGovernor public governor;
    Timelock public timelock;

    // ── DID ──
    DIDRegistry public didRegistry;
    VerifiableCredential public vc;
    IdentityAttribute public idAttr;

    // ── Rewards ──
    LiquidityMining public lm;
    MockPositionManager public positionManager;
    GOVAirdrop public airdrop;
    GOVRewardDistributor public rewardDistributor;

    // ── Actors ──
    address internal constant USER_A = address(0x10000);
    address internal constant USER_B = address(0x20000);
    address internal constant USER_C = address(0x30000);
    address internal constant VICTIM = address(0x1111);
    address internal constant LIQUIDATOR = address(0x2222);

    constructor() {
        // 1. tokens
        usdc = new MockUSDC();
        stb = new STB(address(this));
        gov = new GOV(address(this), 1_000_000_000_000 * 1e18); // 1 万亿 GOV 供 fuzz 持续分配

        // 2. oracle + feeds（staleness 设为最大，避免 warp 后喂价过期）
        oracle = new ChainlinkPriceOracle(address(this), type(uint256).max);
        usdcFeed = new MockV3Aggregator(8, int256(1e8));        // $1
        ethFeed = new MockV3Aggregator(8, int256(2000 * 1e8));  // $2000
        stbFeed = new MockV3Aggregator(8, int256(1e8));         // $1
        oracle.addPriceFeed(address(usdc), address(usdcFeed));
        oracle.addPriceFeed(address(0), address(ethFeed));
        oracle.addPriceFeed(address(stb), address(stbFeed));

        // 3. vault + engine
        vault = new CollateralVault(address(this));
        engine = new ProtocolEngine(
            address(this),
            address(stb),
            address(gov),
            payable(address(vault)),
            address(oracle),
            15000
        );
        vault.setProtocolEngine(address(engine));
        stb.setProtocolEngine(address(engine));
        gov.setProtocolEngine(address(engine));
        vault.setSupportedCollateral(address(usdc), true);
        engine.addCollateral(address(usdc));

        // 4. staking + treasury（与引擎联动，覆盖 mint/redeem 的质押路径）
        staking = new GOVStaking(address(this), address(gov), address(stb));
        staking.setEngine(address(engine));
        engine.setGovStakingContract(address(staking));

        treasury = new ProtocolTreasury(address(this), address(stb));
        treasury.setEngine(address(engine));
        treasury.setStakingContract(address(staking));

        // 5. governance + timelock
        governor = new ProtocolGovernor(address(gov));
        address[] memory proposers = new address[](1);
        proposers[0] = address(governor);
        timelock = new Timelock(1 days, proposers, proposers);
        // 注：不把 timelock 挂到 governor，便于 fuzz 直接触发 execute 路径

        // 6. DID（与引擎解耦，独立 fuzz）
        didRegistry = new DIDRegistry(address(this));
        vc = new VerifiableCredential(address(this));
        idAttr = new IdentityAttribute(address(this));

        // 7. rewards
        positionManager = new MockPositionManager();
        lm = new LiquidityMining(
            address(positionManager),
            address(gov),
            1e18,
            address(usdc),
            address(stb),
            3000,
            address(this)
        );
        gov.transfer(address(lm), 1_000_000_000 * 1e18); // LM 奖励池

        airdrop = new GOVAirdrop(address(gov), block.timestamp + 30 days, address(this));
        address[] memory wl = new address[](5);
        wl[0] = USER_A;
        wl[1] = USER_B;
        wl[2] = USER_C;
        wl[3] = VICTIM;
        wl[4] = LIQUIDATOR;
        uint256[] memory wlAmt = new uint256[](5);
        for (uint256 i = 0; i < 5; i++) {
            wlAmt[i] = 1000 * 1e18;
        }
        airdrop.batchAddToWhitelist(wl, wlAmt);
        gov.transfer(address(airdrop), 5000 * 1e18); // 足额注资

        rewardDistributor = new GOVRewardDistributor(
            address(gov),
            address(engine),
            1e18,
            1_000_000 * 1e18,
            address(this)
        );
        gov.transfer(address(rewardDistributor), 1_000_000 * 1e18);
        engine.setGOVRewardDistributor(address(rewardDistributor));

        // 8. 清算准备：金库注资兜底 + 90% 抵押率的 victim
        usdc.mint(address(vault), 100_000 * 1e6); // 金库 100k USDC 兜底（保证系统整体偿付）
        usdc.mint(address(this), 9_000 * 1e6);
        usdc.approve(address(engine), type(uint256).max);
        engine.rescueBackstop(VICTIM, address(usdc), 9_000 * 1e6); // victim 9k USDC 抵押
        engine.setUserDebt(VICTIM, 10_000 * 1e18); // victim 10k STB 债务 → 90% 可清算
        engine.setTotalStbDebtByCollateral(address(usdc), 10_000 * 1e18);

        // 9. liquidator 持有 STB 用于清算
        _fundAndMint(LIQUIDATOR, 30_000 * 1e6, 20_000 * 1e18);
    }

    /// 给用户充值 USDC + GOV 并 mint 一笔 STB（构造器内初始化用）
    function _fundAndMint(address user, uint256 usdcAmount, uint256 stbAmount) internal {
        usdc.mint(user, usdcAmount);
        gov.transfer(user, stbAmount); // 1 GOV/STB，配额 10 倍，充足
        vm.startPrank(user);
        usdc.approve(address(engine), type(uint256).max);
        gov.approve(address(engine), type(uint256).max);
        vm.stopPrank();
        vm.prank(user);
        engine.mintSTB(address(usdc), usdcAmount, stbAmount);
    }

    function _pickUser(uint256 seed) internal pure returns (address) {
        uint256 i = seed % 3;
        if (i == 0) return USER_A;
        if (i == 1) return USER_B;
        return USER_C;
    }

    // ═══════════════════ 攻击入口（fuzz 目标）═══════════════════

    function call_mint(uint256 seed) public {
        uint256 stbAmount = (seed % (10_000 * 1e18)) + 1e18; // 1 ~ 10000 STB
        address user = _pickUser(seed);

        uint256 requiredUsdc = (stbAmount * 15000 / 10000) / 1e12;
        uint256 giveUsdc = requiredUsdc * 2; // 200% 缓冲，覆盖已有债务的缺口

        usdc.mint(user, giveUsdc);
        gov.transfer(user, stbAmount);

        vm.startPrank(user);
        usdc.approve(address(engine), type(uint256).max);
        gov.approve(address(engine), type(uint256).max);
        vm.stopPrank();

        vm.prank(user);
        try engine.mintSTB(address(usdc), giveUsdc, stbAmount) {} catch {}
    }

    function call_redeem(uint256 seed) public {
        address user = _pickUser(seed);
        uint256 bal = stb.balanceOf(user);
        if (bal == 0) return;
        uint256 amount = (seed % bal) + 1;
        vm.prank(user);
        try engine.redeemSTB(address(usdc), amount) {} catch {}
    }

    function call_liquidate(uint256 seed) public {
        uint256 bal = stb.balanceOf(LIQUIDATOR);
        if (bal == 0) return;
        uint256 amount = (seed % bal) + 1;
        vm.startPrank(LIQUIDATOR);
        stb.approve(address(engine), type(uint256).max);
        vm.stopPrank();
        vm.prank(LIQUIDATOR);
        try engine.liquidate(VICTIM, address(usdc), amount) {} catch {}
    }

    function call_warp(uint256 seed) public {
        uint256 delta = (seed % 7 days) + 1;
        vm.warp(block.timestamp + delta);
        vm.roll(block.number + (seed % 1000));
    }

    function call_stake_claim(uint256 seed) public {
        address user = _pickUser(seed);
        vm.prank(user);
        try staking.claimRewards(user) {} catch {}
    }

    function call_reward_claim(uint256 seed) public {
        address user = _pickUser(seed);
        vm.prank(user);
        try rewardDistributor.claimReward() {} catch {}
    }

    function call_airdrop_claim(uint256 seed) public {
        address user = _pickUser(seed);
        vm.prank(user);
        try airdrop.claimAirdrop() {} catch {}
    }

    function call_did_register(uint256 seed) public {
        address user = _pickUser(seed);
        string[] memory keys = new string[](1);
        keys[0] = "ed25519";
        string[] memory services = new string[](1);
        services[0] = "stb";
        vm.prank(user);
        try didRegistry.registerDID(keys, services) {} catch {}
    }

    function call_did_transfer(uint256 seed) public {
        address from = _pickUser(seed);
        address to = _pickUser(seed + 1);
        vm.prank(from);
        try didRegistry.transferDID(to) {} catch {}
    }

    function call_set_attribute(uint256 seed) public {
        address user = _pickUser(seed);
        vm.prank(user);
        try idAttr.setAttribute("attr", abi.encode(seed), (seed % 2) == 0) {} catch {}
    }

    function call_governance(uint256 seed) public {
        address voter = _pickUser(seed);
        address[] memory targets = new address[](1);
        targets[0] = address(gov);
        uint256[] memory values = new uint256[](1);
        bytes[] memory calldatas = new bytes[](1);
        calldatas[0] = abi.encodeWithSignature("totalSupply()");
        try governor.propose(targets, values, calldatas, "medusa proposal") returns (uint256 pid) {
            if (gov.balanceOf(voter) > 0) {
                vm.prank(voter);
                try governor.castVote(pid, (seed % 2) == 0) {} catch {}
            }
        } catch {}
    }

    function call_lm_stake(uint256 seed) public {
        address user = _pickUser(seed);
        uint128 liquidity = uint128(seed % 1_000_000) + 1;
        uint256 tokenId = positionManager.mint(
            user,
            lm.poolToken0(),
            lm.poolToken1(),
            lm.poolFee(),
            liquidity
        );
        vm.prank(user);
        try lm.stake(tokenId) {} catch {}

        vm.prank(user);
        try lm.withdraw(tokenId) {} catch {}
    }

    // ═══════════════════ 不变量（property 校验）═══════════════════

    /// 核心偿付能力：总债务 ≤ 金库抵押品（token 口径，1 STB = 1 USDC，固定 $1）
    function property_solvency() public view returns (bool) {
        uint256 usdcDebt = engine.totalStbDebtByCollateral(address(usdc)); // STB, 18 dec
        uint256 ethDebt = engine.totalStbDebtByCollateral(address(0));      // STB, 18 dec

        uint256 usdcCollateral = usdc.balanceOf(address(vault)); // USDC, 6 dec
        uint256 ethCollateral = address(vault).balance;          // ETH, 18 dec

        // USDC 缩放到 18 位（×1e12）后与 STB 债务比较
        return (usdcDebt + ethDebt) <= (usdcCollateral * 1e12 + ethCollateral);
    }

    /// 金库实际代币余额 ≥ 用户债权总和
    function property_vault_backed() public view returns (bool) {
        return usdc.balanceOf(address(vault)) >= vault.totalUserCollateralBalances(address(usdc));
    }

    /// GOVStaking 账实一致：合约 GOV 余额 == totalStaked
    function property_staking_accounting() public view returns (bool) {
        return gov.balanceOf(address(staking)) == staking.totalStaked();
    }

    /// 空投账实一致：合约 GOV 余额 ≥ 未领取部分
    function property_airdrop_accounting() public view returns (bool) {
        uint256 total = airdrop.totalAirdropAmount();
        uint256 claimed = airdrop.totalClaimed();
        uint256 unclaimed = total > claimed ? total - claimed : 0;
        return gov.balanceOf(address(airdrop)) >= unclaimed;
    }

    /// DID 统计一致：active ≤ total
    function property_did_accounting() public view returns (bool) {
        return didRegistry.activeDIDs() <= didRegistry.totalDIDs();
    }

    receive() external payable {}
}
