# STB 超额抵押稳定币系统 — 项目说明

## 项目概述

STB 是一个超额抵押稳定币协议，运行在 Ethereum Sepolia 测试网上。系统采用**超额抵押 + 治理代币配额 + DID 信用分级**的模型，通过超额抵押铸造 STB 稳定币，辅以 GOV 治理代币和 DID 身份系统实现动态参数调节。前端集成 Uniswap V3 做市、自定义 SwapRouter 兑换等完整 DeFi 功能。

## 核心功能

### 1. 稳定币铸造与赎回

- **多抵押品支持**：USDC（Circle 官方 Sepolia USDC）和 ETH 两种抵押品
- **动态抵押率**：默认 150%，可由治理合约投票增减（步长 0.25%）
- **GOV 质押机制**：铸造 STB 需同步质押 GOV 代币（默认 10%），防止无成本超发
- **铸币配额**：1 GOV = N STB 铸造额度，配合 DID 等级获得乘数（最高 11x）
- **费用系统**：铸造费 0.3%、赎回费 0.45%，80% 分配给 GOV 质押者，20% 归协议金库
- **分抵押品债务跟踪**：合约层精确记录每种抵押品对应的 STB 债务，前端按 Vault 独立展示抵押率

### 2. DID 身份与差异化抵押

- **10 级 DID 系统（Level 1–10）**：等级由链上行为积分驱动，等级越高，抵押率要求越低（每级减 5%，最高减 50%）
  - Level 1: 142.5%（减 5%）
  - Level 4: 120%（减 20%）
  - Level 10: 75%（减 50%）
- **行为积分机制**：积分与 GOV 持有量无关，只由链上行为累积——首次铸 STB +10、之后每 100 STB +1、赎回 +5、投票 +2、被清算 −40，积分自动映射到 1–10 级
- **注册入口**：前端 `/did` 页面（首页 DID Profile 卡片 / 导航栏头像图标均可进入），支持注册 DID、设置 NFT 头像、加密身份属性
- **可验证凭证**：支持 KYC、CREDIT、QUALIFICATION、GOVERNANCE 四种凭证类型
- **链上 DID Registry**：身份与钱包地址绑定（DID 形如 `did:stb:0x…`），协议自动读取用户等级
- **创新意义**：将链上身份与 DeFi 风险参数结合，合规用户享受更优交易条件

### 3. 治理系统与 GOV 代币

- **GOV 代币三重定位**：
  1. 治理投票权——投票权重 = GOV 余额 × DID 等级倍率，提案门槛为总供应量 4%
  2. 铸币配额——1 GOV = 10 STB 铸造额度，再乘 DID 等级乘数（最高 11x）
  3. 铸币质押物——铸 STB 需锁定 STB 面值 10% 的 GOV，自动质押赚 STB 奖励，赎回时返还
- **Governor + Timelock**：完整的 DAO 治理流程，重要参数变更需经过延迟执行
- **可治理参数**：抵押率、铸币/赎回费率、GOV 比例、配额比例、清算参数等
- **GOV 质押**：质押 GOV 获得协议费用分红
- **GOV 获取途径**：初始供应、首次铸 STB 奖励、流动性挖矿、空投
- **流动性挖矿**：为 STB/USDC LP 提供者发放 GOV 奖励

### 4. 清算与风控

- **自动清算**：抵押率低于 110% 时触发，协议直接清算无需第三方
- **第三方清算**：清算者可获得 5% 清算奖金
- **最大清算比例**：单次最多清算用户 50% 债务，防止过度清算
- **Rescue Backstop**：协议 Owner 可注入抵押品救援用户仓位，记录留置权（Lien）
- **账户冻结**：监管合规功能，可冻结特定地址

### 5. Uniswap V3 做市

- **Pool Manager 页面**：一站式管理 STB/USDC 流动性
- **多费率档支持**：0.05%、0.3%、1% 三种费率，按需创建
- **Factory 动态寻址**：通过 Uniswap V3 Factory 的 `getPool` 按 token pair + fee 查询池子
- **集中流动性**：支持 Full Range / Narrow / Wide / Custom 四种价格区间预设
- **持仓翻页**：活跃仓位上翻下翻查看，已关闭仓位归档到历史记录
- **即时反馈**：显示当前价格、Tick 范围、待领取手续费，一键 Collect
- **创建池子说明**：Uniswap V3 一 token pair + 费率只能创建一个池子，不可删除

### 6. 自定义兑换路由（SwapRouter）

- **自定义 SwapRouter 合约**：封装 Uniswap V3 兑换路径
- **池子白名单**：需 Verify 注册池子后才能用于兑换，防止路由到恶意池
- **多费率档切换**：选择最优费率池进行兑换
- **滑点保护**：可自定义滑点容忍度
- **ETH/USDC/STB 三币兑换**：支持任意两个之间的兑换

### 7. 前端体验

- **11 个功能页面**：Home、Issuer、Swap、Pool Manager、Holder、Admin、Risk Manager、Governance、Regulator、DID Profile、Liquidity Mining
- **实时链上数据**：通过 wagmi v2 + viem 读取所有合约状态
- **钱包连接**：RainbowKit 支持多钱包
- **Toast 通知**：交易成功/失败即时弹窗
- **持仓可视化**：Vault 抵押率进度条、持仓详情、警报历史
- **交易回执解析**：自动从 ERC721 Transfer 事件解析 mint 出的 Position NFT ID

## 技术架构

```
contracts/           # Solidity 智能合约
  core/
    STB.sol          # 稳定币 ERC20
    GOV.sol          # 治理代币 ERC20
    ProtocolEngine.sol   # 核心引擎（铸造/赎回/清算/配额）
    CollateralVault.sol  # 抵押品金库
    ChainlinkPriceOracle.sol  # Chainlink 预言机
    PriceOracle.sol     # 预言机接口
    ProtocolTreasury.sol     # 协议金库
    GOVStaking.sol     # GOV 质押
  governance/
    Governor.sol       # 治理合约（投票）
    Timelock.sol       # 时间锁
  did/
    DIDRegistry.sol    # DID 身份注册表（等级/信誉/行为积分）
    VerifiableCredential.sol  # 可验证凭证
    IdentityAttribute.sol     # 身份属性（含 NFT 头像）
  rewards/
    GOVRewardDistributor.sol  # 首次铸币 GOV 奖励
    GOVAirdrop.sol            # GOV 空投
    LiquidityMining.sol       # 流动性挖矿
  swap/
    SwapRouter.sol     # 自定义兑换路由
  interfaces/         # Chainlink 聚合器接口
  mocks/              # 测试用 mock 合约

server/              # Node.js 后端
  _core/
    routers.ts        # tRPC API 路由
    index.ts          # Express 服务入口

client/src/          # React 前端
  pages/
    Home.tsx          # 首页（功能入口）
    Issuer.tsx        # 铸造/赎回
    Swap.tsx          # 兑换
    PoolManager.tsx   # 流动性管理
    Holder.tsx        # 持币者
    Admin.tsx         # 管理员
    RiskManager.tsx   # 风控管理
    Governance.tsx    # 治理投票
    Regulator.tsx     # 监管
    DIDProfile.tsx    # DID 身份管理
    LiquidityMining.tsx  # 流动性挖矿
  components/         # UI 组件
  hooks/              # 自定义 Hooks
  lib/                # 合约 ABI + 地址
```

## 创新点

### 1. DID 身份驱动的差异化抵押率
传统稳定币协议对所有用户一视同仁。本系统将链上身份（DID）等级与抵押率要求绑定，经过 KYC 和信用验证的用户享受更低的抵押率，实现**风险分层管理**——这在合规 DeFi 场景中具有实际应用价值。

### 2. 分抵押品债务精确跟踪
大多数多抵押品稳定币只记录用户总债务，不区分债务来源。本系统在合约层新增 `totalStbDebtByCollateral` 映射，精确追踪每种抵押品对应的 STB 发行量，前端按 Vault 独立展示抵押率，让用户清楚了解每个仓位健康度。

### 3. 自定义 SwapRouter + 白名单机制
不使用 Uniswap 通用路由，而是部署自定义 SwapRouter 并引入 `verifyPool` 白名单注册。好处是：
- 防止用户被路由到仿冒/恶意池子
- 协议可将交易流引导至协议认可的池子
- 预留协议级手续费抽取逻辑

### 4. 完整的 DeFi + 治理 + 身份三合一
不只是一个稳定币铸造协议，而是集成了**铸造/赎回**、**AMM 做市**、**DAO 治理**、**DID 身份**四大模块的完整 DeFi 平台，各模块之间通过合约互相关联（如 DID 影响抵押率、GOV 质押影响铸币额度）。

### 5. 前端交互动效与信息透明度
- 持仓翻页查看、历史归档、关闭标记
- 按钮禁用时显示上下文提示（为什么不能点）
- 交易回执自动解析 Position NFT ID
- 分 Vault 独立抵押率可视化
- 创建池子时明确告知 Uniswap V3 限制

## 合约部署（Sepolia）

> 以根目录 `deployments-sepolia.json` 为唯一权威来源，下表为当前快照。

| 合约 | 地址 |
|------|------|
| STB | `0x89895f19E49B1dc381f2f6e1dE944fb1A577d387` |
| GOV | `0xc8bb7f7188c97857ad8DBFa5692675A6b297d750` |
| ProtocolEngine | `0xae835061F3B1662d145d8bbBAEC32eefb8326c7F` |
| CollateralVault | `0x1B1Ed6c2867d853F7cB75B3983ABbAE70E266698` |
| ChainlinkPriceOracle | `0xbdf868e14Df3aa7B9cA955334643706d301144CA` |
| ProtocolTreasury | `0x814fA605B4a6120EEc90A6D48E8Ca1b3c5f799Ec` |
| GOVStaking | `0x6ADa6A3636e527B036dA94B3930C97e722e6216b` |
| Governor | `0x7F03156D15b3B1927771Dec507cdaD624410EE1F` |
| Timelock | `0xaAD7Dc98F58B3038477EDA16271bD64cDAE06884` |
| DIDRegistry | `0xc9663460B08971c639f8741d6cCdfbcB03E23A2b` |
| VerifiableCredential | `0x804526e2c7B52aF3c17389be92934BC299c9B6D7` |
| IdentityAttribute | `0x287FC41e3Fe1e338E37Bf7a6E7158304f9E3Dc3A` |
| SwapRouter | `0x225E011242c88a32131cEEb3Dfe5D7eB334043FD` |
| GOVAirdrop | `0x01c7Fd3d81094C1Babd640c8F341B09cEeF1eaA6` |
| GOVRewardDistributor | `0x3c1e41E3919A4Beeae61A926BE5Fb54a22D0c327` |
| LiquidityMining | `0x4fD3c7dDFb8b436153B75148eF2994A4a46F5617` |
| MockWETH | `0x5F9F90B25aF9531cFBEB294BCF3f17fcb0983502` |
| USDC（Circle 官方） | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |
