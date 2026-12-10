# STB 超额抵押稳定币系统 — 安全审计报告

> **审计对象**：STB 超额抵押稳定币系统（Solidity 智能合约，共 17 个业务合约 + mock）
> **审计时间**：2026-12
> **审计方法**：人工代码审计 + Slither 静态分析
> **部署网络**：Ethereum Sepolia（测试网）
> **Solidity 版本**：^0.8.20（部分合约 ^0.8.19）

---

## 一、概述

本报告对 STB 稳定币系统的智能合约进行了安全审计，覆盖：

- **核心协议**：ProtocolEngine（铸造/赎回/清算/风控）、CollateralVault（抵押品金库）、ChainlinkPriceOracle（预言机）、STB/GOV（代币）、ProtocolTreasury、GOVStaking
- **治理**：ProtocolGovernor、Timelock
- **身份**：DIDRegistry、VerifiableCredential、IdentityAttribute
- **奖励**：LiquidityMining、GOVAirdrop、GOVRewardDistributor
- **交易**：SwapRouter（封装 Uniswap V3）

**总体结论**：合约整体质量良好——正确使用 OpenZeppelin 库、SafeERC20、ReentrancyGuard，未发现可直接盗取资金的严重漏洞（如重入攻击、整数溢出、权限绕过）。主要问题是**经济/逻辑层面的 bug**（已修复）和若干**低危的安全加固项**（待修复）。

---

## 二、审计方法

1. **人工代码审计**：逐合约阅读核心逻辑（资金流转、权限控制、经济模型），重点检查铸币/赎回/清算的经济正确性、权限边界、边界条件。
2. **Slither 静态分析**：使用 Slither（61 个合约、102 个检测器）扫描，共 357 个结果，全部为 INFO 级别（无 HIGH/MEDIUM）。

> ⚠️ 重要：Slither **未发现**本报告中的高危/中危问题（铸币费债务错配、DID 倍率初始化不全）——因为它们是**经济逻辑 bug**，不属于静态分析检测的模式。这印证了"**静态工具 + 人工审计必须结合**"的原则。

---

## 三、发现总结

| 严重程度 | 数量 | 状态 |
|---|---|---|
| 高危 | 1 | ✅ 已修复 |
| 中危 | 1 | ✅ 已修复 |
| 低危 | 3 | ⚠️ 待修复 |
| 建议 | 5 | ⚠️ 可选 |
| 信息（Slither 风格/性能） | 若干 | — |

---

## 四、详细发现

### 🔴 高危

#### H-1 铸币费导致「债务 > 余额」，用户无法全额赎回

- **位置**：`contracts/core/ProtocolEngine.sol` — `mintSTB()` / `redeemSTB()`
- **状态**：✅ 已修复（`userDebt += stbToMint`），已重新部署

**描述**：铸币时扣除 0.3% 手续费，用户实际收到 `stbToMint = stbAmount - fee`，但债务却按全额 `stbAmount` 记账。

```solidity
uint256 fee = (stbAmount * mintingFee) / 10000;
uint256 stbToMint = stbAmount - fee;
stbToken.mint(msg.sender, stbToMint);   // 只收到 99.7%
userDebt[msg.sender] += stbAmount;      // ❌ 债务记成 100%
```

**影响**：用户铸 100 STB 只收到 99.7，却欠 100。赎回时 `require(balanceOf >= stbAmount)` 永远差 0.3%，**无法全额赎回**，且这 0.3% 对应的抵押品永久锁死在金库。

**修复**：`userDebt[msg.sender] += stbToMint`（债务按实际收到的 STB 记），`totalStbDebtByCollateral` 同步修改。

---

### 🟡 中危

#### M-1 DID 倍率只初始化到 Level 4，Level 5–10 = 0（收益归零）

- **位置**：`contracts/governance/Governor.sol`、`contracts/rewards/LiquidityMining.sol` 构造函数
- **状态**：✅ 已修复（构造函数补全 Level 5–10），已重新部署

**描述**：`didVotingMultipliers` / `didRewardMultipliers` 只在构造函数里初始化 Level 0–4，Level 5–10 未初始化（默认为 0）。

```solidity
didVotingMultipliers[0] = 100;  // 1x
...
didVotingMultipliers[4] = 500;  // 5x
// Level 5-10 缺失 → 默认为 0
```

**影响**：DID 等级 5–10 的用户，投票权重和流动性挖矿奖励会变成 **0（而不是更高倍率）**，与"等级越高收益越高"的设计完全相反。

**修复**：构造函数补全 Level 5–10（600–1000，Level 10 受合约上限 1000 限制）。

---

### 🟠 低危（待修复）

#### L-1 `autoLiquidate` 兑换无滑点保护

- **位置**：`contracts/core/ProtocolEngine.sol#1286` — `autoLiquidate()`
- **状态**：⚠️ 待修复

**描述**：自动清算时把查封的 ETH 换成 USDC，`amountOutMin` 传了 `0`：

```solidity
swapRouter.call{value: ethToSeize}(
  abi.encodeWithSignature("swapExactTokensForTokens(...)",
    address(0), usdc, ethToSeize,
    uint256(0),          // ← amountOutMin = 0，零滑点保护
    block.timestamp + 300)
);
```

**影响**：可被 MEV 夹击（sandwich attack），换到的 USDC 减少。虽为 owner-only（风险有限），但属真实隐患。

**修复**：传入一个合理的 `amountOutMin`（如按预言机价格算出的 95%）。

#### L-2 多个 setter 缺少零地址校验

- **位置**：`ProtocolEngine.setSwapRouter` / `setGovStakingContract` / `setTreasury`、`GOVStaking.setEngine` / `setTreasury`、`ProtocolTreasury` 各 setter、`Governor.setTimelock` 等
- **状态**：⚠️ 待修复

**影响**：owner 误设 `address(0)` 会导致对应功能静默失效（如 `setSwapRouter(0)` 让自动清算废掉）。

**修复**：给这些 setter 加 `require(_x != address(0), "...")`。

#### L-3 Checks-Effects-Interactions 顺序（状态变量在外部调用之后写）

- **位置**：`ProtocolEngine` 的 `mintSTB` / `redeemSTB` / `liquidate` / `autoLiquidate` 等
- **状态**：⚠️ 建议优化（已有 `nonReentrant` 保护，风险已缓解）

**描述**：多处"先外部调用、后写状态变量"（如 `totalStbDebtByCollateral -= stbAmount` 在 `stbToken.burn` 之后）。虽因 `nonReentrant` 修饰符而当前安全，但不符合最佳实践。

**建议**：调整为"先写状态、后外部调用"（CEI 顺序）。

---

### 🔵 建议（可选）

| # | 问题 | 位置 | 说明 |
|---|---|---|---|
| S-1 | 治理 Timelock 集成不完整 | `Governor.sol` | `execute` 要求 `msg.sender == timelock`，但 `queue` 未真正调用 Timelock 的 schedule，治理执行闭环不完整 |
| S-2 | 缺事件 | `ProtocolEngine.setGovernor`、`DIDRegistry.setProtocolEngine` | 关键状态变更无事件，链上可追溯性差 |
| S-3 | 未继承接口 | `GOVStaking`、`DIDRegistry`、`GOVRewardDistributor` | 接口已定义但未显式 `is IXXX` 声明 |
| S-4 | 可改 `immutable` | 各合约的 token/oracle/vault 地址 | 省 gas + 部署后不可改（安全加固） |
| S-5 | 缺少不变量测试 | `test/` | 当前为单测，建议补 fuzz / invariant 测试 |

---

## 五、Slither 静态分析结果摘要

**扫描规模**：61 个合约，102 个检测器，357 个结果，**全部为 INFO 级别（无 HIGH/MEDIUM）**。

主要发现类别：

| 检测器 | 说明 | 评估 |
|---|---|---|
| `missing-zero-check` | setter 缺零地址校验 | 有效（对应 L-2） |
| `reentrancy-benign` / `reentrancy-events` | CEI 顺序 | 有 nonReentrant，良性 |
| `calls-loop` | 循环内外部调用 | 循环有界，风险低 |
| `low-level-calls` | 低层 `.call{value}` | 暴露了 autoLiquidate 无滑点（对应 L-1） |
| `immutable-states` | 地址可改 immutable | 有效（对应 S-4） |
| `timestamp` | `block.timestamp` 比较 | 正常使用（timelock/喂价/截止时间） |
| `naming-convention` / `shadowing` / `too-many-digits` | 命名/字面量风格 | 纯风格，噪音 |
| `assembly` / `pragma` / `solc-version` | OpenZeppelin 库 / 编译器版本 | 噪音（依赖库代码） |

---

## 六、上线主网仍需的工作（简）

本报告之外的差距——**主要不在代码，而在安全、合规、资金、风控**：

1. **专业第三方审计**（Trail of Bits / OpenZeppelin 等）+ 形式化验证 + bug bounty
2. **法律合规**（货币传输牌照、证券法、AML/KYC）—— 稳定币最大门槛
3. **清算机器人**（自动化盯盘清算）
4. **预言机**：STB/GOV 无真实喂价（当前 mock）
5. **治理闭环**（Timelock 完整集成）
6. **多签钱包**（当前单私钥）
7. **监控/告警/应急预案**

---

## 七、免责声明

本审计基于审计时点的代码快照，不构成对合约安全性的保证。智能合约审计无法发现所有潜在问题，上线前应进行多轮专业审计与持续安全监测。本报告为学习/研究性质项目的内部审计记录。
