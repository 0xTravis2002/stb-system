> [English](README.md) · [中文](README.zh-CN.md)

# STB Over-Collateralized Stablecoin System

An **over-collateralized stablecoin** protocol running on the Ethereum Sepolia testnet. The system model:

> **Over-collateralization + governance token quota + DID credit tiering**

- **Over-collateralization**: deposit USDC / ETH and mint STB at a 150% collateral ratio (1 STB = $1)
- **Governance token quota**: minting STB requires staking GOV — 1 GOV = N STB minting quota, scaled by a DID-level multiplier
- **DID credit tiering**: on-chain identity levels (1–10) lower the collateral requirement, boost the mint quota, and increase voting power

The frontend integrates Uniswap V3 market making, a custom SwapRouter, DAO governance, DID identity, and other full DeFi features.

## Screenshots

| Home | Issuer (mint / redeem) |
|------|-------------------------|
| ![Home](screenshots/home.JPG) | ![Issuer](screenshots/issuer.JPG) |

| Swap | Pool Manager |
|------|--------------|
| ![Swap](screenshots/swap.JPG) | ![Pool Manager](screenshots/pool-manager.JPG) |

| Governance | Liquidity Mining |
|------------|------------------|
| ![Governance](screenshots/governance.JPG) | ![Liquidity Mining](screenshots/liquidity-mining.JPG) |

| Holder (1) | Holder (2) |
|------------|------------|
| ![Holder 1](screenshots/holder1.JPG) | ![Holder 2](screenshots/holder2.JPG) |

| Admin | Regulator |
|--------|-----------|
| ![Admin](screenshots/admin.JPG) | ![Regulator](screenshots/regulator.JPG) |

| Risk Manager | |
|--------------|---|
| ![Risk Manager](screenshots/risk.JPG) | |

---

## 0. Project location

**The project root** is the directory containing this `README.md` (anywhere you clone it locally). All commands below should be run from the project root; all file paths are relative to it.

```
project-root/
├── contracts/          ← Solidity contracts (deployment)
├── scripts/            ← deploy / fix scripts
├── server/             ← Node.js backend (runtime)
├── client/             ← React frontend (runtime)
├── shared/             ← shared types / constants
├── test/               ← contract tests
├── .env                ← environment variables (required)
├── hardhat.config.js   ← Hardhat config (networks, solc)
├── package.json        ← dependencies & npm scripts
└── deployments-sepolia.json  ← Sepolia deployment output (auto-generated)
```

---

## 1. Requirements

| Environment | Version | Notes |
|-------------|---------|-------|
| Node.js | ≥ 20.19 (22 LTS recommended) | Vite 7 minimum |
| pnpm | ≥ 10 | package manager — must use pnpm |
| MetaMask | latest | browser wallet, connect to Sepolia |
| Test ETH | some | from a Sepolia faucet |

Optional:
- **Infura / Alchemy account**: to get a Sepolia RPC URL (you can also use the public RPC `https://ethereum-sepolia.publicnode.com`)
- **WalletConnect project ID**: from https://cloud.walletconnect.com

---

## 2. Install dependencies

From the project root:

```bash
pnpm install
```

This reads the root `package.json` and installs into `node_modules/`.

---

## 3. Configure environment variables (.env)

Create or edit `.env` in the project root with the following variables:

```bash
# WalletConnect project ID (from cloud.walletconnect.com)
VITE_WALLET_CONNECT_PROJECT_ID=your-project-id

# Sepolia RPC (used by deploy script and frontend; may be the same)
SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/your-infura-id
VITE_SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/your-infura-id

# Deployer private key (NEVER commit this!)
PRIVATE_KEY=your-deployer-private-key
```

> Variables are read by `hardhat.config.js` (deploy: `SEPOLIA_RPC_URL` / `PRIVATE_KEY`) and by Vite (frontend: `VITE_*`).

---

## 4. Deploy to Sepolia

> All four steps are run from the project root.

### 1. Compile contracts

```bash
pnpm compile
# equivalent to: npx hardhat compile
```

Compiles the Solidity contracts under `contracts/`; artifacts go to `artifacts/` and `cache/`.

### 2. Run the deploy script

```bash
pnpm deploy:sepolia
# equivalent to: npx hardhat run scripts/deploy-sepolia.cjs --network sepolia
```

The script (at `scripts/deploy-sepolia.cjs`) deploys all contracts (STB, GOV, ProtocolEngine, CollateralVault, ChainlinkPriceOracle, ProtocolTreasury, GOVStaking, Governor, Timelock, DIDRegistry, SwapRouter, …), wires them together (setProtocolEngine / setGovernor / setDIDRegistry, …), and writes the addresses to `deployments-sepolia.json`.

### 3. Price feeds

ETH/USD and USDC/USD use **official Chainlink Sepolia feeds** (live prices). STB/USD and GOV/USD are custom tokens with no official feed, so the deploy script deploys mock feeds (STB = $1, GOV = $0.5), available immediately after deployment.

> The deploy script sets `maxPriceStaleness` to 1 year (31536000 s) so the fixed timestamps of mock feeds are never rejected as stale. If a previous deployment left stale feeds, `pnpm fix:price-feeds` replaces them; `pnpm fix:staleness` fixes the staleness threshold separately.

### 4. (Optional) verify contracts

```bash
npx hardhat run scripts/verify-sepolia.cjs --network sepolia
```

---

## 5. Files to modify after deployment

### Auto-synced (no manual edit)

**`client/src/lib/contracts.ts`** (frontend contract addresses)

During `pnpm deploy:sepolia`, the script automatically:
1. Syncs the addresses in the `SEPOLIA_CONTRACTS` constant (matching `deployments-sepolia.json`)
2. Creates the USDC/STB Uniswap V3 pool (1:1, 0.3% fee) and syncs the pool address to `STBUSDC_LP`

### May need to change

**`.env`** (root) — update `SEPOLIA_RPC_URL`, `VITE_SEPOLIA_RPC_URL`, `PRIVATE_KEY`, `VITE_WALLET_CONNECT_PROJECT_ID` if you switch RPC or deployer.

### Usually no change needed

- **`client/src/lib/web3Config.ts`**: reads RPC via `import.meta.env.VITE_SEPOLIA_RPC_URL`.
- **`deployments-sepolia.json`** (root): auto-generated by the deploy script.

### Local development

This project is **Sepolia-only** (no local Hardhat chain support). Frontend contract addresses are fixed in `SEPOLIA_CONTRACTS` in `client/src/lib/contracts.ts`.

---

## 6. Run locally

> Run from the project root; open http://localhost:3000 after startup.

### Option A: one command (recommended)

```bash
pnpm dev
```

Starts the Express + tRPC backend in `server/` together with the Vite frontend in `client/` in one process, defaulting to `http://localhost:3000` (auto-increments if the port is taken).

### Option B: frontend only

```bash
pnpm frontend    # Vite frontend only (no tRPC backend)
```

---

## 7. Common commands

> All run from the project root.

| Command | Description |
|---------|-------------|
| `pnpm install` | Install dependencies |
| `pnpm dev` | Start dev server (frontend + backend) |
| `pnpm frontend` | Frontend only (Vite) |
| `pnpm compile` | Compile contracts |
| `pnpm deploy:sepolia` | Deploy to Sepolia |
| `pnpm fix:price-feeds` | Fix USDC/USD and other mock feeds |
| `pnpm fix:staleness` | Fix price-feed staleness threshold |
| `pnpm check` | TypeScript type check |
| `pnpm test` | Frontend unit tests (Vitest) |
| `npx hardhat test` | Contract tests (Hardhat) |
| `pnpm build` | Production build |

---

## 8. Directory structure

All paths are relative to the project root.

```
project-root/
│
├── contracts/                  # Solidity contracts (deployment)
│   ├── core/                   #   STB / GOV / ProtocolEngine / CollateralVault
│   │                           #   ChainlinkPriceOracle / ProtocolTreasury / GOVStaking
│   ├── governance/             #   Governor / Timelock (DAO governance)
│   ├── did/                    #   DIDRegistry / VerifiableCredential / IdentityAttribute
│   ├── rewards/                #   GOVRewardDistributor / GOVAirdrop / LiquidityMining
│   ├── swap/                   #   SwapRouter (wraps Uniswap V3)
│   ├── interfaces/             #   Chainlink aggregator interfaces
│   └── mocks/                  #   MockV3Aggregator (price-feed mocks), etc.
│
├── scripts/                    # deploy / diagnose / fix scripts
│   ├── deploy-sepolia.cjs      #   main Sepolia deploy script
│   ├── fix-price-feeds.cjs     #   fix ETH/USD, USDC/USD feeds
│   └── fix-staleness.cjs       #   fix staleness threshold
│
├── server/                     # Node.js backend (runtime)
│   └── _core/                  #   Express + tRPC entry / routes
│
├── client/                     # React frontend (runtime)
│   ├── src/pages/              #   feature pages (Issuer/Swap/Holder/Admin, …)
│   └── src/lib/                #   contract addresses + ABI + web3 config
│       ├── contracts.ts        #     ★ contract addresses (update after deploy)
│       └── web3Config.ts       #     wagmi/viem network config
│
├── shared/                     # shared types & constants
├── test/                       # contract tests
│
├── .env                        # ★ env vars (RPC / private key / WalletConnect)
├── hardhat.config.js           # Hardhat config (networks, solc version)
├── package.json                # dependencies & npm scripts (pnpm entry)
├── vite.config.ts              # Vite frontend build config
└── deployments-sepolia.json    # Sepolia deployment output (auto-generated)
```

Files marked ★ are the ones you need to adapt to your own environment.

---

## 9. Deployed contract addresses (Sepolia)

> `deployments-sepolia.json` is the single source of truth; the table below is a snapshot.

| Contract | Address |
|----------|---------|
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
| USDC (Circle official) | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |

Price feeds:

| Feed | Address | Price | Source |
|------|---------|-------|--------|
| ETH/USD | `0x694AA1769357215DE4FAC081bf1f309aDC325306` | live | Chainlink official |
| USDC/USD | `0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E` | live | Chainlink official |
| STB/USD | `0x419c87469380dd52900912724997d81027bE0a13` | $1.00 | mock |
| GOV/USD | `0x249faca67fEf99368DA84e07865b3df6C587a490` | $0.50 | mock |

---

## 10. Core mechanism overview

### Collateral ratio (CR)

- Default collateral ratio **150%**, adjustable via governance
- Higher DID level lowers the required ratio (5% per level, `getEffectiveCollateralRatio()`):

| DID level | Ratio discount | Required ratio | Mint quota multiplier |
|-----------|---------------|----------------|----------------------|
| None (Level 0) | 0% | 150% | 1x |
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

### DID identity level (behavior-score driven)

DID level (1–10) is determined **only by behavior score (`behaviorScore`), independent of GOV holdings**. Registration defaults to Level 1 with 0 points.

| Behavior score | Level |
|----------------|-------|
| 0–4 | 1 (default) |
| 5–14 | 2 |
| 15–29 | 3 |
| 30–49 | 4 |
| 50–74 | 5 |
| 75–104 | 6 |
| 105–139 | 7 |
| 140–179 | 8 |
| 180–224 | 9 |
| ≥225 | 10 |

Points accumulate only through on-chain behavior (recorded automatically by ProtocolEngine / Governor via `recordBehavior`):

| Behavior | Points |
|----------|--------|
| First STB mint | +10 |
| Each additional 100 STB minted | +1 |
| Successful redeem / repay | +5 |
| Governance vote | +2 |
| Getting liquidated | −40 |

Higher DID level benefits three areas: lower collateral requirement (table above), higher mint-quota multiplier (table above), and higher governance voting weight.

### GOV token

GOV is the governance token (ERC20, 18 decimals) with three roles:

1. **Voting power**: voting weight = GOV balance × DID level multiplier; proposal quorum is 4% of total supply
2. **Mint quota**: 1 GOV = 10 STB minting quota (`quotaRatio`), scaled by the DID-level multiplier
3. **Mint collateral**: minting STB requires staking 10% of the STB face value in GOV (`govPortion`), auto-staked into GOVStaking to earn STB rewards and returned on redemption

GOV sources: initial supply (deployer), first-mint reward (GOVRewardDistributor), liquidity mining (LiquidityMining), airdrop (GOVAirdrop). Only ProtocolEngine can mint/burn GOV.

### Liquidation

- Triggered when overall collateral ratio falls below **110%** (`liquidationThreshold`)
- Liquidation paths: third-party `liquidate()` (5% bonus), Owner `autoLiquidate()`, Guardian `guardianRedeem()`, Owner `rescueBackstop()`
- At most 50% of debt per liquidation (`maxLiquidationRatio`)
- Additional risk controls: account freeze (`frozenAccounts`) and protocol pause (`whenNotPaused`)

---

## 11. DID registration

### Entry points

Three ways to reach the DID page (route `/did`):

1. The "DID Profile" card on the home page
2. The round avatar icon on the top-right of the nav bar
3. The "View Profile / View Details" menu on the Admin / Governance / Regulator pages

### Registration steps

1. Connect MetaMask (Sepolia) and open the DID page
2. When unregistered, a "Register Your DID" form appears:
   - **Public Keys**: required, at least one (any string, e.g. your wallet address)
   - **Service Endpoints**: optional, may be empty
3. Click **Register DID** → confirm in MetaMask
4. A DID is auto-generated: `did:stb:0xYourWalletAddress`, status Registered, Level 1, reputation 0

### Features after registration

| Feature | Description |
|---------|-------------|
| NFT avatar | Set an ERC721/ERC1155 NFT as avatar (must own the NFT and the contract must be whitelisted by Admin) |
| Identity attributes | Store encrypted key-value data (e.g. name/email), public or private |
| Verifiable credentials | View issued credentials (KYC / credit, etc.) |

> Note: credential issuance, issuer authorization, and manual DID level / reputation changes currently have **no frontend UI** — the owner or an authorized issuer must call the contract directly via script/Hardhat (`authorizeIssuer` / `issueCredential` / `updateDIDLevel` / `updateReputation`).

---

## 12. Tests

> Run from the project root.

```bash
pnpm test              # frontend unit tests (Vitest + React Testing Library)
npx hardhat test       # contract tests (Hardhat)
pnpm check             # TypeScript type check
```

## 13. Security audit

The contracts went through three layers of review, forming a "find → fix → re-test" loop:

| Method | Result |
|--------|--------|
| Manual code review | Found 2 high + 1 medium economic-logic bugs |
| Slither static analysis | 61 contracts / 102 detectors / 357 results, all INFO (no HIGH/MEDIUM) |
| Medusa invariant fuzzing | Covers every business contract; 37 tests (incl. 5 invariants) all pass |

**High/medium issues fixed**:

- **H-1 mint-fee debt mismatch**: the 0.3% mint fee was recorded as full debt, making full redemption impossible. Fixed.
- **H-2 collateral reuse (insolvency)**: `mintSTB` reused existing collateral without counting existing debt, letting two mints drive the ratio to 75%. Caught by Medusa's `property_solvency` invariant. Fixed.
- **M-1 DID multipliers only initialized to level 4**: levels 5–10 earned zero. Fixed.

**Medusa re-test**: after the fixes, a harness covering every contract (core/governance/DID/rewards/staking) ran ~2.5M calls in 5 minutes — **37/37 passed, `property_solvency` re-test PASS**.

See [`AUDIT_REPORT.md`](./AUDIT_REPORT.md) for details.
