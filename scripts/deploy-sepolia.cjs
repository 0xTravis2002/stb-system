const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

// Sepolia real USDC address (Circle USDC on Sepolia)
const SEPOLIA_USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";

// Note: Chainlink's ETH/USD + USDC/USD feeds on Sepolia have been retired,
// so this script deploys mock feeds for all four pairs instead of hardcoding
// the now-defunct Chainlink feed addresses.

// Sepolia Uniswap V3 addresses
const SEPOLIA_UNISWAP = {
  Factory: "0x0227628f3F023bb0B980b67D528571c95c6DaC1c",
  WETH: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
  PositionManager: "0x1238536071E1c677A632429e3655c799b22cDA52",
};

// Real Chainlink price feeds on Sepolia (STB/USD + GOV/USD are custom tokens — keep mocked)
const CHAINLINK_ETH_USD_SEPOLIA = "0x694AA1769357215DE4FAC081bf1f309aDC325306";
const CHAINLINK_USDC_USD_SEPOLIA = "0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E";

async function main() {
  console.log("Starting Sepolia deployment...");
  console.log("Network:", hre.network.name);

  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying contracts with account:", deployer.address);
  console.log("Account balance:", (await hre.ethers.provider.getBalance(deployer.address)).toString());
  console.log("Using real USDC at:", SEPOLIA_USDC);

  const ownerAddress = deployer.address;
  console.log("Owner address:", ownerAddress);

  // Skip MockUSDC deployment — use real USDC on Sepolia

  // 1. Deploy STB Token
  console.log("\n1. Deploying STB Token...");
  const STB = await hre.ethers.getContractFactory("STB");
  const stb = await STB.deploy(ownerAddress);
  await stb.waitForDeployment();
  const stbAddress = await stb.getAddress();
  console.log("STB Token deployed to:", stbAddress);

  // 2. Deploy GOV Token
  console.log("\n2. Deploying GOV Token...");
  const GOV = await hre.ethers.getContractFactory("GOV");
  const initialSupply = hre.ethers.parseEther("1000000");
  const gov = await GOV.deploy(ownerAddress, initialSupply);
  await gov.waitForDeployment();
  const govAddress = await gov.getAddress();
  console.log("GOV Token deployed to:", govAddress);

  // 3. Deploy MockV3Aggregator feeds for STB/USD, GOV/USD (ETH/USD + USDC/USD use real Chainlink)
  console.log("\n3. Deploying Mock Aggregators (all price pairs)...");
  const MockV3Aggregator = await hre.ethers.getContractFactory("contracts/mocks/MockV3Aggregator.sol:MockV3Aggregator");

  // ETH/USD uses the real Chainlink Sepolia feed instead of a mock
  const ethUsdFeedAddress = CHAINLINK_ETH_USD_SEPOLIA;

  // USDC/USD uses the real Chainlink Sepolia feed instead of a mock
  const usdcUsdFeedAddress = CHAINLINK_USDC_USD_SEPOLIA;

  const stbUsdFeed = await MockV3Aggregator.deploy(8, 100000000); // $1.00
  await stbUsdFeed.waitForDeployment();
  const stbUsdFeedAddress = await stbUsdFeed.getAddress();
  console.log("STB/USD Mock Feed deployed to:", stbUsdFeedAddress);

  const govUsdFeed = await MockV3Aggregator.deploy(8, 50000000); // $0.50
  await govUsdFeed.waitForDeployment();
  const govUsdFeedAddress = await govUsdFeed.getAddress();
  console.log("GOV/USD Mock Feed deployed to:", govUsdFeedAddress);

  // 4. Deploy ChainlinkPriceOracle
  console.log("\n4. Deploying ChainlinkPriceOracle...");
  const ChainlinkPriceOracle = await hre.ethers.getContractFactory("ChainlinkPriceOracle");
  const maxPriceStaleness = 31536000; // 1 year — mock feeds use fixed timestamps, so a short staleness window would make them revert as "price too stale"
  const oracle = await ChainlinkPriceOracle.deploy(ownerAddress, maxPriceStaleness);
  await oracle.waitForDeployment();
  const oracleAddress = await oracle.getAddress();
  console.log("ChainlinkPriceOracle deployed to:", oracleAddress);

  // 5. Add price feeds (ETH/USD + USDC/USD use real Chainlink; STB/GOV use mocks)
  console.log("\n5. Adding price feeds to oracle...");
  const usdcAddr = SEPOLIA_USDC;
  await (await oracle.addPriceFeed(hre.ethers.ZeroAddress, ethUsdFeedAddress)).wait();
  console.log("Added ETH/USD Chainlink feed:", ethUsdFeedAddress);
  await (await oracle.addPriceFeed(usdcAddr, usdcUsdFeedAddress)).wait();
  console.log("Added USDC/USD Chainlink feed for:", usdcAddr);
  await (await oracle.addPriceFeed(stbAddress, stbUsdFeedAddress)).wait();
  console.log("Added STB/USD mock feed:", stbUsdFeedAddress);
  await (await oracle.addPriceFeed(govAddress, govUsdFeedAddress)).wait();
  console.log("Added GOV/USD mock feed:", govUsdFeedAddress);

  // 6. Deploy CollateralVault
  console.log("\n6. Deploying CollateralVault...");
  const CollateralVault = await hre.ethers.getContractFactory("CollateralVault");
  const vault = await CollateralVault.deploy(ownerAddress);
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log("CollateralVault deployed to:", vaultAddress);

  // 7. Deploy ProtocolEngine
  console.log("\n7. Deploying ProtocolEngine...");
  const ProtocolEngine = await hre.ethers.getContractFactory("ProtocolEngine");
  const initialCollateralRatio = 15000;
  const engine = await ProtocolEngine.deploy(
    ownerAddress,
    stbAddress,
    govAddress,
    vaultAddress,
    oracleAddress,
    initialCollateralRatio
  );
  await engine.waitForDeployment();
  const engineAddress = await engine.getAddress();
  console.log("ProtocolEngine deployed to:", engineAddress);

  // 7.5 Deploy ProtocolTreasury (receives STB fees, distributes to GOV stakers)
  console.log("\n7.5 Deploying ProtocolTreasury...");
  const ProtocolTreasury = await hre.ethers.getContractFactory("ProtocolTreasury");
  const protocolTreasury = await ProtocolTreasury.deploy(ownerAddress, stbAddress);
  await protocolTreasury.waitForDeployment();
  const protocolTreasuryAddress = await protocolTreasury.getAddress();
  console.log("ProtocolTreasury deployed to:", protocolTreasuryAddress);

  // 7.6 Deploy GOVStaking (GOV staking for collateral backing)
  console.log("\n7.6 Deploying GOVStaking...");
  const GOVStaking = await hre.ethers.getContractFactory("GOVStaking");
  const govStaking = await GOVStaking.deploy(ownerAddress, govAddress, stbAddress);
  await govStaking.waitForDeployment();
  const govStakingAddress = await govStaking.getAddress();
  console.log("GOVStaking deployed to:", govStakingAddress);

  // 8. Deploy Governor
  console.log("\n8. Deploying Governor...");
  const Governor = await hre.ethers.getContractFactory("ProtocolGovernor");
  const governor = await Governor.deploy(govAddress);
  await governor.waitForDeployment();
  const governorAddress = await governor.getAddress();
  console.log("Governor deployed to:", governorAddress);

  // 9. Deploy Timelock (with reasonable delay for testnet: 1 hour)
  console.log("\n9. Deploying Timelock...");
  const Timelock = await hre.ethers.getContractFactory("Timelock");
  const timelockDelay = 3600; // 1 hour on Sepolia
  const timelock = await Timelock.deploy(
    timelockDelay,
    [governorAddress],
    [governorAddress]
  );
  await timelock.waitForDeployment();
  const timelockAddress = await timelock.getAddress();
  console.log("Timelock deployed to:", timelockAddress);

  // 10. Deploy GOVAirdrop
  console.log("\n10. Deploying GOVAirdrop...");
  const GOVAirdrop = await hre.ethers.getContractFactory("GOVAirdrop");
  const claimDeadline = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
  const airdrop = await GOVAirdrop.deploy(govAddress, claimDeadline, ownerAddress);
  await airdrop.waitForDeployment();
  const airdropAddress = await airdrop.getAddress();
  console.log("GOVAirdrop deployed to:", airdropAddress);

  // 11. Deploy GOVRewardDistributor
  console.log("\n11. Deploying GOVRewardDistributor...");
  const GOVRewardDistributor = await hre.ethers.getContractFactory("GOVRewardDistributor");
  const rewardPerSTB = hre.ethers.parseEther("0.02");
  const initialRewardPool = hre.ethers.parseEther("100000");
  const rewardDistributor = await GOVRewardDistributor.deploy(
    govAddress,
    engineAddress,
    rewardPerSTB,
    initialRewardPool,
    ownerAddress
  );
  await rewardDistributor.waitForDeployment();
  const rewardDistributorAddress = await rewardDistributor.getAddress();
  console.log("GOVRewardDistributor deployed to:", rewardDistributorAddress);

  // 12. Deploy LiquidityMining (Uniswap V3 NFT position staking)
  console.log("\n12. Deploying LiquidityMining (V3 NFT staking)...");
  const LiquidityMining = await hre.ethers.getContractFactory("LiquidityMining");
  const rewardPerBlock = hre.ethers.parseEther("1");
  const poolFee = 3000; // 0.3%
  const liquidityMining = await LiquidityMining.deploy(
    SEPOLIA_UNISWAP.PositionManager,
    govAddress,
    rewardPerBlock,
    usdcAddr,
    stbAddress,
    poolFee,
    ownerAddress
  );
  await liquidityMining.waitForDeployment();
  const liquidityMiningAddress = await liquidityMining.getAddress();
  console.log("LiquidityMining deployed to:", liquidityMiningAddress);

  // 14. Deploy DIDRegistry
  console.log("\n14. Deploying DIDRegistry...");
  const DIDRegistry = await hre.ethers.getContractFactory("DIDRegistry");
  const didRegistry = await DIDRegistry.deploy(ownerAddress);
  await didRegistry.waitForDeployment();
  const didRegistryAddress = await didRegistry.getAddress();
  console.log("DIDRegistry deployed to:", didRegistryAddress);

  // 15. Deploy VerifiableCredential
  console.log("\n15. Deploying VerifiableCredential...");
  const VerifiableCredential = await hre.ethers.getContractFactory("VerifiableCredential");
  const verifiableCredential = await VerifiableCredential.deploy(ownerAddress);
  await verifiableCredential.waitForDeployment();
  const verifiableCredentialAddress = await verifiableCredential.getAddress();
  console.log("VerifiableCredential deployed to:", verifiableCredentialAddress);

  // 16. Deploy IdentityAttribute
  console.log("\n16. Deploying IdentityAttribute...");
  const IdentityAttribute = await hre.ethers.getContractFactory("IdentityAttribute");
  const identityAttribute = await IdentityAttribute.deploy(ownerAddress);
  await identityAttribute.waitForDeployment();
  const identityAttributeAddress = await identityAttribute.getAddress();
  console.log("IdentityAttribute deployed to:", identityAttributeAddress);

  // 17. Deploy MockWETH (for SwapRouter compatibility)
  console.log("\n17. Deploying MockWETH...");
  const MockWETH = await hre.ethers.getContractFactory("MockWETH");
  const weth = await MockWETH.deploy();
  await weth.waitForDeployment();
  const wethAddress = await weth.getAddress();
  console.log("MockWETH deployed to:", wethAddress);

  // 18. Deploy SwapRouter
  console.log("\n18. Deploying SwapRouter...");
  const SwapRouter = await hre.ethers.getContractFactory("SwapRouter");
  const swapRouter = await SwapRouter.deploy(
    SEPOLIA_UNISWAP.Factory,
    SEPOLIA_UNISWAP.WETH,
    usdcAddr,
    stbAddress
  );
  await swapRouter.waitForDeployment();
  const swapRouterAddress = await swapRouter.getAddress();
  console.log("SwapRouter deployed to:", swapRouterAddress);

  // ======================== Configuration ========================
  console.log("\n=== Configuring contracts ===");

  // Initialize default credential types
  console.log("Initializing default credential types...");
  await (await verifiableCredential.configureCredentialType("KYC", true, 365)).wait();
  await (await verifiableCredential.configureCredentialTypeWithLevel("CREDIT", true, 180, 2)).wait();
  await (await verifiableCredential.configureCredentialTypeWithLevel("QUALIFICATION", true, 730, 3)).wait();
  await (await verifiableCredential.configureCredentialType("GOVERNANCE", true, 365)).wait();

  // Set ProtocolEngine in STB
  await (await stb.setProtocolEngine(engineAddress)).wait();
  console.log("STB: ProtocolEngine set");

  // Set ProtocolEngine in GOV
  await (await gov.setProtocolEngine(engineAddress)).wait();
  console.log("GOV: ProtocolEngine set");

  // Set Governor in GOV
  await (await gov.setGovernor(governorAddress)).wait();
  console.log("GOV: Governor set");

  // Set DIDRegistry in GOV
  await (await gov.setDIDRegistry(didRegistryAddress)).wait();
  console.log("GOV: DIDRegistry set");

  // Set ProtocolEngine in Vault
  await (await vault.setProtocolEngine(engineAddress)).wait();
  console.log("Vault: ProtocolEngine set");

  // Set Governor in Vault
  await (await vault.setGovernor(governorAddress)).wait();
  console.log("Vault: Governor set");

  // Set Governor in ProtocolEngine
  await (await engine.setGovernor(governorAddress)).wait();
  console.log("ProtocolEngine: Governor set");

  // Set Timelock in Governor
  await (await governor.setTimelock(timelockAddress)).wait();
  console.log("Governor: Timelock set to", timelockAddress);
  await (await governor.setTimelockDelay(timelockDelay)).wait();
  console.log("Governor: Timelock delay set to", timelockDelay, "s");

  // Set DIDRegistry in Governor + initialize DID voting multipliers (levels 5-10)
  await (await governor.setDIDRegistry(didRegistryAddress)).wait();
  console.log("Governor: DIDRegistry set");
  for (let i = 5; i <= 10; i++) {
    await (await governor.setDIDVotingMultiplier(i, Math.min((i + 1) * 100, 1000))).wait();
  }
  console.log("Governor: DID voting multipliers initialized (levels 5-10)");

  // Set DIDRegistry in ProtocolEngine
  await (await engine.setDIDRegistry(didRegistryAddress)).wait();
  console.log("ProtocolEngine: DIDRegistry set");

  // Set ProtocolEngine in DIDRegistry (for behavior score recording)
  await (await didRegistry.setProtocolEngine(engineAddress)).wait();
  console.log("DIDRegistry: ProtocolEngine set");

  // Wire ProtocolTreasury and GOVStaking into ProtocolEngine
  await (await engine.setTreasury(protocolTreasuryAddress)).wait();
  console.log("ProtocolEngine: Treasury set to", protocolTreasuryAddress);
  await (await engine.setGovStakingContract(govStakingAddress)).wait();
  console.log("ProtocolEngine: GOVStaking set to", govStakingAddress);

  // Set SwapRouter in ProtocolEngine (for autoLiquidation ETH→USDC swap)
  await (await engine.setSwapRouter(swapRouterAddress)).wait();
  console.log("ProtocolEngine: SwapRouter set to", swapRouterAddress);

  await (await protocolTreasury.setEngine(engineAddress)).wait();
  console.log("ProtocolTreasury: Engine set");
  await (await protocolTreasury.setStakingContract(govStakingAddress)).wait();
  console.log("ProtocolTreasury: Staking contract set");

  await (await govStaking.setEngine(engineAddress)).wait();
  console.log("GOVStaking: Engine set");
  await (await govStaking.setTreasury(protocolTreasuryAddress)).wait();
  console.log("GOVStaking: Treasury set");

  // Set DIDRegistry in LiquidityMining
  await (await liquidityMining.setDIDRegistry(didRegistryAddress)).wait();
  console.log("LiquidityMining: DIDRegistry set");

  // Add collaterals
  console.log("\nAdding supported collaterals...");
  await (await vault.setSupportedCollateral(usdcAddr, true)).wait();
  await (await vault.setSupportedCollateral(hre.ethers.ZeroAddress, true)).wait();
  console.log("Vault: USDC + ETH set as supported");

  await (await engine.addCollateral(usdcAddr)).wait();
  await (await engine.addCollateral(hre.ethers.ZeroAddress)).wait();
  console.log("ProtocolEngine: USDC + ETH added as collateral");

  // Fund incentive contracts with GOV tokens
  console.log("\nFunding incentive contracts...");

  const airdropFundAmount = hre.ethers.parseEther("50000");
  try {
    await (await gov.transfer(airdropAddress, airdropFundAmount)).wait();
    console.log(`Funded ${hre.ethers.formatEther(airdropFundAmount)} GOV to airdrop`);
  } catch (e) {
    console.error("Failed to fund airdrop:", e.message);
  }

  try {
    await (await gov.transfer(rewardDistributorAddress, initialRewardPool)).wait();
    console.log(`Funded ${hre.ethers.formatEther(initialRewardPool)} GOV to reward distributor`);
  } catch (e) {
    console.error("Failed to fund reward distributor:", e.message);
  }

  const liquidityMiningRewardPool = hre.ethers.parseEther("50000");
  try {
    await (await gov.transfer(liquidityMiningAddress, liquidityMiningRewardPool)).wait();
    console.log(`Funded ${hre.ethers.formatEther(liquidityMiningRewardPool)} GOV to liquidity mining`);
  } catch (e) {
    console.error("Failed to fund liquidity mining:", e.message);
  }

  // Note: No faucet funding on Sepolia. The faucet is disabled on testnet.
  // Users must obtain Sepolia ETH from public faucets and USDC from the Circle faucet.

  // 18.5 Create USDC/STB Uniswap V3 pool (1:1, fee 0.3%)
  console.log("\n18.5 Creating USDC/STB Uniswap V3 pool...");
  const POOL_FEE = 3000; // 0.3% — matches LiquidityMining poolFee and SwapRouter DEFAULT_FEE
  // sqrtPriceX96 for 1:1 (token0=USDC 6d, token1=STB 18d → price=1e12 → sqrt=1e6 * 2^96)
  const SQRT_PRICE_X96_1_TO_1 = 1_000_000n * (1n << 96n);
  let stbusdcPoolAddress = hre.ethers.ZeroAddress;
  try {
    const posMgr = await hre.ethers.getContractAt(
      ["function createAndInitializePoolIfNecessary(address,address,uint24,uint160) returns (address)"],
      SEPOLIA_UNISWAP.PositionManager
    );
    await (await posMgr.createAndInitializePoolIfNecessary(SEPOLIA_USDC, stbAddress, POOL_FEE, SQRT_PRICE_X96_1_TO_1)).wait();
    console.log("createAndInitializePoolIfNecessary tx sent");
  } catch (e) {
    console.log("(pool may already exist):", e.shortMessage || e.message);
  }
  const uniswapFactory = await hre.ethers.getContractAt(
    ["function getPool(address,address,uint24) view returns (address)"],
    SEPOLIA_UNISWAP.Factory
  );
  stbusdcPoolAddress = await uniswapFactory.getPool(SEPOLIA_USDC, stbAddress, POOL_FEE);
  console.log("USDC/STB pool address:", stbusdcPoolAddress);

  // ======================== Save deployment info ========================
  const deploymentInfo = {
    network: hre.network.name,
    chainId: 11155111,
    deployer: deployer.address,
    realUSDC: SEPOLIA_USDC,
    contracts: {
      STB: stbAddress,
      GOV: govAddress,
      ChainlinkPriceOracle: oracleAddress,
      CollateralVault: vaultAddress,
      ProtocolEngine: engineAddress,
      ProtocolTreasury: protocolTreasuryAddress,
      GOVStaking: govStakingAddress,
      Governor: governorAddress,
      Timelock: timelockAddress,
      MockWETH: wethAddress,
      GOVAirdrop: airdropAddress,
      GOVRewardDistributor: rewardDistributorAddress,
      LiquidityMining: liquidityMiningAddress,
      DIDRegistry: didRegistryAddress,
      VerifiableCredential: verifiableCredentialAddress,
      IdentityAttribute: identityAttributeAddress,
      SwapRouter: swapRouterAddress,
    },
    priceFeeds: {
      ETH_USD: ethUsdFeedAddress,
      USDC_USD: usdcUsdFeedAddress,
      STB_USD: stbUsdFeedAddress,
      GOV_USD: govUsdFeedAddress,
    },
    uniswapV3: {
      Factory: SEPOLIA_UNISWAP.Factory,
      WETH: SEPOLIA_UNISWAP.WETH,
      PositionManager: SEPOLIA_UNISWAP.PositionManager,
      STBUSDC_Pool: stbusdcPoolAddress,
    },
    timestamp: new Date().toISOString(),
  };

  const deploymentPath = path.join(__dirname, "../deployments-sepolia.json");
  fs.writeFileSync(deploymentPath, JSON.stringify(deploymentInfo, null, 2));
  console.log("\nDeployment info saved to:", deploymentPath);

  // ======================== Auto-sync frontend contracts.ts ========================
  const contractsTsPath = path.join(__dirname, "../client/src/lib/contracts.ts");
  if (fs.existsSync(contractsTsPath)) {
    let source = fs.readFileSync(contractsTsPath, "utf8");
    const addressUpdates = {
      MockUSDC: SEPOLIA_USDC,
      MockWETH: wethAddress,
      STB: stbAddress,
      GOV: govAddress,
      ChainlinkPriceOracle: oracleAddress,
      PriceOracle: oracleAddress,
      CollateralVault: vaultAddress,
      ProtocolEngine: engineAddress,
      ProtocolTreasury: protocolTreasuryAddress,
      GOVStaking: govStakingAddress,
      Governor: governorAddress,
      Timelock: timelockAddress,
      GOVAirdrop: airdropAddress,
      GOVRewardDistributor: rewardDistributorAddress,
      LiquidityMining: liquidityMiningAddress,
      DIDRegistry: didRegistryAddress,
      VerifiableCredential: verifiableCredentialAddress,
      IdentityAttribute: identityAttributeAddress,
      SwapRouter: swapRouterAddress,
      UniswapPositionManager: SEPOLIA_UNISWAP.PositionManager,
    };
    // 池地址若成功创建则一并同步（否则保留 contracts.ts 原值）
    if (stbusdcPoolAddress && stbusdcPoolAddress !== hre.ethers.ZeroAddress) {
      addressUpdates.STBUSDC_LP = stbusdcPoolAddress;
    }

    // 只替换 SEPOLIA_CONTRACTS 块，避免误改 LOCALHOST_CONTRACTS
    const sepStart = source.indexOf("const SEPOLIA_CONTRACTS = {");
    const sepEnd = source.indexOf("} as const;", sepStart);
    if (sepStart === -1 || sepEnd === -1) {
      console.warn("\n[warn] 未找到 SEPOLIA_CONTRACTS 块，跳过前端地址同步");
    } else {
      let block = source.slice(sepStart, sepEnd);
      let synced = 0;
      for (const [field, addr] of Object.entries(addressUpdates)) {
        // 用 ^ 锚定行首，避免 PriceOracle 误匹配 ChainlinkPriceOracle 等子串
        const re = new RegExp(`^(\\s*${field}: ')0x[0-9a-fA-F]{40}(')`, "m");
        if (re.test(block)) {
          block = block.replace(re, `$1${addr}$2`);
          synced++;
        } else {
          console.warn(`  [warn] contracts.ts: 未找到字段 "${field}"，已跳过`);
        }
      }
      source = source.slice(0, sepStart) + block + source.slice(sepEnd);
      fs.writeFileSync(contractsTsPath, source);
      console.log(`\n已自动同步 ${synced} 个地址到 client/src/lib/contracts.ts`);
    }
  } else {
    console.warn("\n[warn] 未找到 client/src/lib/contracts.ts，跳过前端地址同步");
  }

  // ======================== Summary ========================
  console.log("\n=== Sepolia Deployment Summary ===");
  console.log("Network: Sepolia (chainId: 11155111)");
  console.log("Deployer:", deployer.address);
  console.log("Real USDC:", SEPOLIA_USDC);
  console.log("STB Token:", stbAddress);
  console.log("GOV Token:", govAddress);
  console.log("ChainlinkPriceOracle:", oracleAddress);
  console.log("CollateralVault:", vaultAddress);
  console.log("ProtocolEngine:", engineAddress);
  console.log("ProtocolTreasury:", protocolTreasuryAddress);
  console.log("GOVStaking:", govStakingAddress);
  console.log("Governor:", governorAddress);
  console.log("Timelock:", timelockAddress);
  console.log("GOVAirdrop:", airdropAddress);
  console.log("GOVRewardDistributor:", rewardDistributorAddress);
  console.log("LiquidityMining:", liquidityMiningAddress);
  console.log("DIDRegistry:", didRegistryAddress);
  console.log("VerifiableCredential:", verifiableCredentialAddress);
  console.log("IdentityAttribute:", identityAttributeAddress);
  console.log("SwapRouter:", swapRouterAddress);
  console.log("MockWETH:", wethAddress);
  console.log("=========================\n");

  console.log("Next steps:");
  console.log("1. (已自动完成) client/src/lib/contracts.ts 地址已同步");
  console.log("2. 若更换 RPC：更新 .env 的 SEPOLIA_RPC_URL / VITE_SEPOLIA_RPC_URL");
  console.log("3. Verify contracts: npx hardhat run scripts/verify-sepolia.cjs --network sepolia");
  console.log("4. Test the deployment on Sepolia");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
