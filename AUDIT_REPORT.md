# STB 超额抵押稳定币系统 — 安全审计报告

> **审计对象**：STB 超额抵押稳定币系统（Solidity 智能合约，共 17 个业务合约 + mock）
> **审计时间**：2026-12
> **审计方法**：人工代码审计 + Slither 静态分析 + Medusa 不变量模糊测试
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

**总体结论**：合约整体质量良好——正确使用 OpenZeppelin 库、SafeERC20、ReentrancyGuard，未发现重入攻击、整数溢出、权限绕过等漏洞。经人工审计 + Slither 静态分析 + **Medusa 不变量模糊测试**，发现并修复了 **2 个高危经济逻辑漏洞**（铸币费债务错配、铸币抵押品复用导致资不抵债）、1 个中危问题（DID 倍率初始化不全），以及若干**低危安全加固项**（待修复）。

---

## 二、审计方法

1. **人工代码审计**：逐合约阅读核心逻辑（资金流转、权限控制、经济模型），重点检查铸币/赎回/清算的经济正确性、权限边界、边界条件。
2. **Slither 静态分析**：使用 Slither（61 个合约、102 个检测器）扫描，共 357 个结果，全部为 INFO 级别（无 HIGH/MEDIUM）。
3. **Medusa 不变量模糊测试**：对铸币/赎回/清算入口进行模糊测试，校验「系统偿付能力」不变量（总债务价值 ≤ 总抵押品价值），发现 H-2 抵押品复用漏洞。修复后以覆盖全部业务合约（core/governance/DID/rewards/staking）的全面 harness 复测：**约 250 万次调用、5 分钟，37 项测试全过（含 5 项不变量），`property_solvency` 复测 PASS**。

> ⚠️ 重要：Slither **未发现**本报告中的高危/中危问题（铸币费债务错配、DID 倍率初始化不全、抵押品复用）——因为它们是**经济逻辑 bug**，不属于静态分析检测的模式。H-2 由 **Medusa 模糊测试**捕获。这印证了"**静态工具 + 模糊测试 + 人工审计必须结合**"的原则。

---

## 三、发现总结

| 严重程度 | 数量 | 状态 |
|---|---|---|
| 高危 | 2 | ✅ 已修复（H-2 待重新部署） |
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

#### H-2 铸币抵押品复用：可无限增发无抵押 STB，导致资不抵债

- **位置**：`contracts/core/ProtocolEngine.sol` — `mintSTB()`
- **状态**：✅ 已修复（代码），⏳ 待重新部署；**Medusa V3 全面模糊测试 37/37 通过，`property_solvency` 复测 PASS**
- **发现方式**：Medusa 不变量模糊测试（`property_solvency` 偿付能力不变量被打破）

**描述**：`mintSTB` 计算 `requiredCollateral` 时只按**本次** `stbAmount` 的 150% 计算，且复用用户金库中已有的抵押品——但没有把**已有债务**计入总抵押要求。

```solidity
uint256 existingBalance = vault.getUserCollateralBalance(msg.sender, collateralToken);
if (existingBalance >= requiredCollateral) {
    // Already enough in vault, no transfer needed   // ❌ 忽略已有债务
} else {
    uint256 shortfall = requiredCollateral - existingBalance;
    ...
}
```

**攻击路径**（两笔即可资不抵债）：

1. 抵押 `1.5 × S₁` USDC，mint `S₁` STB → 债务 `0.997 S₁`，金库 `1.5 S₁`
2. 再 mint `S₂ = S₁`：`existingBalance (1.5 S₁) >= requiredCollateral (1.5 S₂)`，**不追加任何抵押品**，但债务又增加 `0.997 S₂`

结果：总债务 `≈ 1.99 S₁`，总抵押品仍是 `1.5 S₁` → **75% 抵押率，直接资不抵债**。攻击者可将增发的 STB 卖掉换成 USDC 离场，金库无法覆盖流通中的 STB。

**Medusa 复现**：模糊测试使 `totalStbDebtByCollateral[USDC]`（235,016 STB）超过金库 USDC 余额（234,927 USDC），偿付能力不变量 `collateralValue >= debtValue` 被打破。

**修复**：抵押品要求改为覆盖「mint 后的总债务」（`userDebt + stbAmount`），并只从用户钱包划走缺口：

```solidity
uint256 totalDebtAfterMint = userDebt[msg.sender] + stbAmount;
(uint256 totalRequiredCollateral, ) = calculateMintAmountsForUser(
    msg.sender, collateralToken, totalDebtAfterMint
);
uint256 existingBalance = vault.getUserCollateralBalance(msg.sender, collateralToken);
uint256 collateralShortfall = totalRequiredCollateral > existingBalance
    ? totalRequiredCollateral - existingBalance : 0;
require(collateralAmount >= collateralShortfall, "ProtocolEngine: insufficient collateral");
```

修复后每笔 mint 都保证「总抵押 ≥ 150% × 总净债务」，并新增回归测试 `Should require additional collateral when minting against existing debt`。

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
| S-5 | 不变量测试已补充 | `contracts/MedusaInvariants.sol` + `test/` | 已用 Medusa 全面模糊测试覆盖全部业务合约（37 项测试含 5 项不变量，全过），并补充回归单测；建议后续纳入 CI 持续运行 |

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
