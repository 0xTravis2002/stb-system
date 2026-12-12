> [English](README.md) · [中文](README.zh-CN.md)

# STB 超额抵押稳定币系统

一个运行在 Ethereum Sepolia 测试网的**超额抵押稳定币**协议。系统定位是：

> **超额抵押 + 治理代币配额 + DID 信用分级**

- **超额抵押**：存入 USDC / ETH，按 150% 抵押率铸造 STB（1 STB = 1 美元）
- **治理代币配额**：铸造 STB 需同步质押 GOV，1 GOV = N STB 铸造额度，DID 等级带来额度乘数
- **DID 信用分级**：链上身份等级（1-10）可降低抵押率要求、提升额度与投票权重

前端集成 Uniswap V3 做市、自定义 SwapRouter 兑换、DAO 治理、DID 身份等完整 DeFi 功能。

## 界面截图

| 首页 | 铸币 / 赎回 |
|------|-------------|
| ![首页](screenshots/home.JPG) | ![铸币/赎回](screenshots/issuer.JPG) |

| 兑换 | 流动性管理 |
|------|-----------|
| ![兑换](screenshots/swap.JPG) | ![流动性管理](screenshots/pool-manager.JPG) |

| 治理 | 流动性挖矿 |
|------|-----------|
| ![治理](screenshots/governance.JPG) | ![流动性挖矿](screenshots/liquidity-mining.JPG) |

| 持币者 (1) | 持币者 (2) |
|-----------|-----------|
| ![持币者1](screenshots/holder1.JPG) | ![持币者2](screenshots/holder2.JPG) |

| 管理员 | 监管 |
|--------|------|
| ![管理员](screenshots/admin.JPG) | ![监管](screenshots/regulator.JPG) |

| 风控 | |
|------|---|
| ![风控](screenshots/risk.JPG) | |

---

## 〇、项目位置（重要）

**项目根目录**就是本 `README.md` 文件所在的目录（clone 到本地任何位置都行）。下面提到的每个命令，都请在项目根目录下执行；每个文件路径，都是相对这个目录的路径。

```
项目根目录/
├── contracts/          ← 智能合约源码（部署相关）
├── scripts/            ← 部署/修复脚本（部署相关）
├── server/             ← Node.js 后端（运行相关）
├── client/             ← React 前端（运行相关，部署后要改这里）
├── shared/             ← 前后端共享类型/常量
├── test/               ← 合约测试
├── .env                ← 环境变量（必改）
├── hardhat.config.js   ← Hardhat 配置（网络、solidity）
├── package.json        ← 依赖与 npm 脚本
└── deployments-sepolia.json  ← Sepolia 部署产物（自动生成）
```

---

## 一、环境要求

| 环境 | 版本要求 | 说明 |
|------|---------|------|
| Node.js | ≥ 20.19（推荐 22 LTS） | Vite 7 的最低要求 |
| pnpm | ≥ 10 | 包管理器，必须用 pnpm 安装 |
| MetaMask | 最新版 | 浏览器钱包，连接 Sepolia |
| 测试 ETH | 若干 | 从 Sepolia 水龙头领取 |

可选：
- **Infura / Alchemy 账户**：获取 Sepolia RPC URL（也可用公共 RPC `https://ethereum-sepolia.publicnode.com`）
- **WalletConnect 项目 ID**：从 https://cloud.walletconnect.com 免费创建

---

## 二、安装依赖

在**项目根目录**下执行：

```bash
pnpm install
```

会读取根目录的 `package.json`，安装到 `node_modules/`。

---

## 三、配置环境变量（.env）

在**项目根目录**创建或编辑 `.env` 文件，需要以下变量：

```bash
# WalletConnect 项目 ID（从 cloud.walletconnect.com 获取）
VITE_WALLET_CONNECT_PROJECT_ID=你的项目ID

# Sepolia RPC（部署用 + 前端用，可相同）
SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/你的Infura项目ID
VITE_SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/你的Infura项目ID

# 部署账户私钥（切勿提交到 git！）
PRIVATE_KEY=你的部署账户私钥
```

> 变量由根目录的 `hardhat.config.js`（部署用，读 `SEPOLIA_RPC_URL` / `PRIVATE_KEY`）和 Vite（前端，读 `VITE_*`）读取。

---

## 四、部署到 Sepolia

> 以下 4 步全部在**项目根目录**下执行。

### 1. 编译合约

```bash
pnpm compile
# 等价于：npx hardhat compile
```

编译 `contracts/` 下的 Solidity 合约，产物输出到 `artifacts/` 和 `cache/`。

### 2. 执行部署脚本

```bash
pnpm deploy:sepolia
# 等价于：npx hardhat run scripts/deploy-sepolia.cjs --network sepolia
```

脚本位于 `scripts/deploy-sepolia.cjs`。它会部署全部合约（STB、GOV、ProtocolEngine、CollateralVault、ChainlinkPriceOracle、ProtocolTreasury、GOVStaking、Governor、Timelock、DIDRegistry、SwapRouter 等），完成合约间的接线（setProtocolEngine / setGovernor / setDIDRegistry 等），并把地址写入根目录的 `deployments-sepolia.json`。

### 3. 喂价说明

ETH/USD 和 USDC/USD 使用**官方 Chainlink Sepolia 喂价**（实时价格）。STB/USD、GOV/USD 为自定义代币，无官方喂价，由 `scripts/deploy-sepolia.cjs` 部署 mock 喂价（STB=$1、GOV=$0.5），部署后价格立即可用。

> `deploy-sepolia.cjs` 已把 `maxPriceStaleness` 设为 1 年（31536000 秒），保证 mock 喂价的固定时间戳不会被判定为过期。若此前部署遗留了失效喂价，可用 `pnpm fix:price-feeds` 一键替换；`pnpm fix:staleness` 用于单独修复过期阈值。

### 4. （可选）验证合约

```bash
npx hardhat run scripts/verify-sepolia.cjs --network sepolia
```

---

## 五、部署后要修改的文件

### 自动同步（无需手动改）

**`client/src/lib/contracts.ts`**（前端合约地址）

`pnpm deploy:sepolia` 部署时，脚本会**自动**：
1. 把 `SEPOLIA_CONTRACTS` 常量里的合约地址同步更新（与 `deployments-sepolia.json` 一致）
2. 创建 USDC/STB 的 Uniswap V3 池（1:1，费率 0.3%），并把池地址一并同步到 `STBUSDC_LP`

全部无需手动改。

### 可能需要改

**`.env`**（根目录）

如更换了 RPC 或部署账户，更新 `SEPOLIA_RPC_URL`、`VITE_SEPOLIA_RPC_URL`、`PRIVATE_KEY`、`VITE_WALLET_CONNECT_PROJECT_ID`。

### 一般不用改

- **`client/src/lib/web3Config.ts`**：通过 `import.meta.env.VITE_SEPOLIA_RPC_URL` 读 RPC，正常无需改动；只在换链或增删 fallback RPC 时改。
- **`deployments-sepolia.json`**（根目录）：由部署脚本自动生成，勿手改。

### 本地开发相关

本项目**仅支持 Sepolia 网络**（无本地 Hardhat 链支持），前端合约地址固定在 `client/src/lib/contracts.ts` 的 `SEPOLIA_CONTRACTS` 中。

---

## 六、本地运行

> 全部在**项目根目录**下执行。启动后浏览器访问 `http://localhost:3000`。

### 方式 A：一键启动（推荐）

```bash
pnpm dev
```

启动开发服务器，`server/` 的 Express + tRPC 后端与 `client/` 的 Vite 前端**同进程**（开发模式自动集成），默认 `http://localhost:3000`（端口被占用会自动顺延）。

### 方式 B：只启动前端

```bash
pnpm frontend    # 仅 Vite 前端（不含后端 tRPC）
```

---

## 七、常用命令

> 均在**项目根目录**下执行。

| 命令 | 说明 |
|------|------|
| `pnpm install` | 安装依赖 |
| `pnpm dev` | 启动开发服务器（前后端一体） |
| `pnpm frontend` | 仅启动前端 Vite |
| `pnpm compile` | 编译合约 |
| `pnpm deploy:sepolia` | 部署到 Sepolia |
| `pnpm fix:price-feeds` | 修复 USDC/USD 等 mock 喂价 |
| `pnpm fix:staleness` | 修复喂价过期阈值 |
| `pnpm check` | TypeScript 类型检查 |
| `pnpm test` | 运行前端单元测试（Vitest） |
| `npx hardhat test` | 运行合约测试（Hardhat） |
| `pnpm build` | 生产构建 |

---

## 八、目录结构（详细）

所有路径都相对于项目根目录。

```
项目根目录/
│
├── contracts/                  # Solidity 智能合约源码（部署相关）
│   ├── core/                   #   STB / GOV / ProtocolEngine / CollateralVault
│   │                           #   ChainlinkPriceOracle / ProtocolTreasury / GOVStaking
│   ├── governance/             #   Governor / Timelock（DAO 治理）
│   ├── did/                    #   DIDRegistry / VerifiableCredential / IdentityAttribute
│   ├── rewards/                #   GOVRewardDistributor / GOVAirdrop / LiquidityMining
│   ├── swap/                   #   SwapRouter（封装 Uniswap V3）
│   ├── interfaces/             #   Chainlink 聚合器接口
│   └── mocks/                  #   MockV3Aggregator（喂价 mock）等
│
├── scripts/                    # 部署 / 诊断 / 修复脚本（部署相关）
│   ├── deploy-sepolia.cjs      #   Sepolia 部署主脚本
│   ├── fix-price-feeds.cjs     #   修复 ETH/USD、USDC/USD 喂价
│   └── fix-staleness.cjs       #   修复喂价过期阈值
│
├── server/                     # Node.js 后端（运行相关）
│   └── _core/                  #   Express + tRPC 服务入口 / 路由
│
├── client/                     # React 前端（运行相关，部署后要改这里）
│   ├── src/pages/              #   各功能页面（Issuer/Swap/Holder/Admin 等）
│   └── src/lib/                #   合约地址 + ABI + web3 配置
│       ├── contracts.ts        #     ★ 部署后要改的合约地址
│       └── web3Config.ts       #     wagmi/viem 网络配置
│
├── shared/                     # 前后端共享类型与常量
├── test/                       # 合约测试
│
├── .env                        # ★ 环境变量（RPC / 私钥 / WalletConnect）
├── hardhat.config.js           # Hardhat 配置（网络、solidity 版本）
├── package.json                # 依赖与 npm 脚本（pnpm 命令入口）
├── vite.config.ts              # Vite 前端构建配置
└── deployments-sepolia.json    # Sepolia 部署产物（部署脚本自动生成）
```

标 ★ 的是需要按自己环境修改的关键文件。

---

## 九、Sepolia 已部署合约地址

> 以根目录 `deployments-sepolia.json` 为唯一权威来源，下表为当前快照。

| 合约 | 地址 |
|------|------|
| STB | `0x19B5E53783CE2136f7082BE953600473C5CE3846` |
| GOV | `0x083c129C75Fe22c1AB0ea00AF430c05165ef8682` |
| ProtocolEngine | `0x03205eFafC3C63d38a1171020AAb0BC1C84F508D` |
| CollateralVault | `0xBfF172E113191efb9c2cC8Ffc9E5261A7E8B371D` |
| ChainlinkPriceOracle | `0xBd97eC853cf9eAC2D69FEE87fE24A0b4EF4B72d0` |
| ProtocolTreasury | `0x94a90cd4D92959eB7Eb9743F904c923D7AA1Cbc8` |
| GOVStaking | `0x728BF77C77D661A93D752a84D3a369358BFc548C` |
| Governor | `0x4B699903009C024D7E49132eBB78e6cD7FfE72b6` |
| Timelock | `0xBDA6CB89153DA31696c06CCEE02125314F28DeC1` |
| DIDRegistry | `0x511A84015DE8e53a87581757d734bD5Fa3cdDd7a` |
| SwapRouter | `0x52617730c0d88487E8bA61114C8Bea55118e4d48` |
| MockWETH | `0xc011cbc8573373e22A65aF5A448DaDfFA72F71E9` |
| USDC（Circle 官方） | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |

喂价：

| 喂价 | 地址 | 价格 | 来源 |
|------|------|------|------|
| ETH/USD | `0x694AA1769357215DE4FAC081bf1f309aDC325306` | 实时 | Chainlink 官方 |
| USDC/USD | `0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E` | 实时 | Chainlink 官方 |
| STB/USD | `0x419c87469380dd52900912724997d81027bE0a13` | $1.00 | mock |
| GOV/USD | `0x249faca67fEf99368DA84e07865b3df6C587a490` | $0.50 | mock |

---

## 十、核心机制速览

### 抵押率（CR）

- 默认抵押率 **150%**，可由治理调整
- DID 等级越高，抵押率要求越低（每级减 5%，`getEffectiveCollateralRatio()`）：

| DID 等级 | 抵押率减免 | 抵押率要求 | 铸币额度乘数 |
|---------|-----------|-----------|-------------|
| 无（Level 0） | 0% | 150% | 1x |
| Level 1 | 5% | 142.5% | 2x |
| Level 2 | 10% | 135% | 3x |
| Level 3 | 15% | 127.5% | 4x |
| Level 4 | 20% | 120% | 5x |
| Level 5 | 25% | 112.5% | 6x |
| Level 6 | 30% | 105% | 7x |
| Level 7 | 35% | 97.5% | 8x |
| Level 8 | 40% | 90% | 9x |
| Level 9 | 45% | 82.5% | 10x |
| Level 10 | 50% | 75% | 11x |

### DID 身份等级（行为积分驱动）

DID 等级（1–10）**只由行为积分（behaviorScore）决定，与 GOV 持有量无关**。注册时默认 Level 1、0 积分。

| 行为积分 | 等级 |
|---------|------|
| 0–4 | 1（默认） |
| 5–14 | 2 |
| 15–29 | 3 |
| 30–49 | 4 |
| 50–74 | 5 |
| 75–104 | 6 |
| 105–139 | 7 |
| 140–179 | 8 |
| 180–224 | 9 |
| ≥225 | 10 |

积分只能通过链上行为累积（由 ProtocolEngine / Governor 自动调用 `recordBehavior` 记账）：

| 行为 | 积分 |
|------|------|
| 首次铸造 STB | +10 |
| 之后每铸造 100 STB | +1 |
| 成功赎回/还款 | +5 |
| 参与治理投票 | +2 |
| 被清算 | −40 |

DID 等级越高，收益体现在三处：抵押率要求更低（上表）、铸币额度乘数更高（上表）、治理投票权重更高。

### GOV 代币定位

GOV 是治理代币（ERC20，18 位小数），在系统中有三重角色：

1. **治理投票权**：投票权重 = GOV 余额 × DID 等级倍率，提案通过门槛为总供应量 4%
2. **铸币配额**：1 GOV = 10 STB 铸造额度（`quotaRatio`），再乘 DID 等级乘数
3. **铸币质押物**：铸 STB 需锁定 STB 面值 10% 的 GOV（`govPortion`），自动质押进 GOVStaking 赚 STB 奖励，赎回时返还

GOV 来源：初始供应（部署者）、首次铸 STB 奖励（GOVRewardDistributor）、流动性挖矿（LiquidityMining）、空投（GOVAirdrop）。只有 ProtocolEngine 可增发/销毁 GOV。

### 清算

- 整体抵押率低于 **110%**（`liquidationThreshold`）触发可清算
- 清算路径：第三方 `liquidate()`（5% 奖金）、Owner `autoLiquidate()`、Guardian `guardianRedeem()`、Owner `rescueBackstop()`
- 单次最多清算 50% 债务（`maxLiquidationRatio`）
- 另有账户冻结（`frozenAccounts`）与协议暂停（`whenNotPaused`）风控

---

## 十一、DID 身份注册使用

### 入口

三种方式进入 DID 页面（路由 `/did`）：

1. 首页 "DID Profile" 卡片
2. 顶部导航栏右侧的圆形头像图标
3. Admin / Governance / Regulator 页面的 "View Profile / View Details" 菜单

### 注册步骤

1. 连接 MetaMask（Sepolia），进入 DID 页面
2. 未注册时显示 "Register Your DID" 表单：
   - **Public Keys**：必填，至少一个（可填任意字符串，如你的钱包地址）
   - **Service Endpoints**：可选，可留空
3. 点 **Register DID** → MetaMask 确认交易
4. 成功后自动生成 DID：`did:stb:0x你的钱包地址`，状态 Registered、Level 1、信誉 0

### 注册后可用功能

| 功能 | 说明 |
|------|------|
| NFT 头像 | 设置 ERC721/ERC1155 NFT 为头像（需持有该 NFT 且合约被 Admin 白名单） |
| 身份属性 | 存加密 key-value（如 name/email），可选公开或私有 |
| 可验证凭证 | 查看 KYC / 信用等已颁发凭证 |

> 注意：凭证颁发、发行者授权、手动改 DID 等级/信誉等操作**目前前端没有 UI**，需 owner 或授权发行者用脚本/Hardhat 直接调用合约（`authorizeIssuer` / `issueCredential` / `updateDIDLevel` / `updateReputation`）。

---

## 十二、测试

> 均在**项目根目录**下执行。

```bash
pnpm test              # 前端单元测试（Vitest + React Testing Library）
npx hardhat test       # 合约测试（Hardhat）
pnpm check             # TypeScript 类型检查
```

## 十三、安全审计

本项目经过三层审计，形成「发现 → 修复 → 复测」闭环：

| 审计方式 | 结果 |
|----------|------|
| 人工代码审计 | 发现 2 个高危 + 1 个中危经济逻辑漏洞 |
| Slither 静态分析 | 61 合约 / 102 检测器 / 357 结果，全为 INFO 级（无 HIGH/MEDIUM）|
| Medusa 不变量模糊测试 | 覆盖全部业务合约，37 项测试（含 5 项不变量）全过 |

**已修复的高危/中危问题**：

- **H-1 铸币费债务错配**：0.3% 铸币费按全额记债，导致无法全额赎回。已修复。
- **H-2 铸币抵押品复用（资不抵债）**：`mintSTB` 复用已有抵押品却未计入已有债务，两笔铸币即可把抵押率拉到 75%。由 Medusa 的 `property_solvency` 不变量捕获，已修复。
- **M-1 DID 倍率只初始化到 Level 4**：Level 5–10 收益归零。已修复。

**Medusa 复测**：修复后以覆盖 core/governance/DID/rewards/staking 全部合约的 harness 复测（约 250 万次调用、5 分钟），**37/37 通过，`property_solvency` 复测 PASS**。

详细报告见 [`AUDIT_REPORT.md`](./AUDIT_REPORT.md)。
