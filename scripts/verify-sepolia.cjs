const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  console.log("Starting contract verification on Sepolia...");

  const deploymentPath = path.join(__dirname, "../deployments-sepolia.json");

  if (!fs.existsSync(deploymentPath)) {
    console.error("Deployment file not found. Deploy first.");
    console.log("Run: npx hardhat run scripts/deploy-sepolia.cjs --network sepolia");
    process.exit(1);
  }

  const deploymentInfo = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const contracts = deploymentInfo.contracts;
  const priceFeeds = deploymentInfo.priceFeeds;

  console.log("Network:", deploymentInfo.network);
  console.log("Chain ID:", deploymentInfo.chainId);

  const verificationTasks = [
    {
      name: "STB",
      address: contracts.STB,
      constructorArgs: [deploymentInfo.deployer],
    },
    {
      name: "GOV",
      address: contracts.GOV,
      constructorArgs: [deploymentInfo.deployer, "1000000000000000000000000"],
    },
    {
      name: "MockV3Aggregator (STB/USD)",
      address: priceFeeds.STB_USD,
      constructorArgs: [8, 100000000],
    },
    {
      name: "MockV3Aggregator (GOV/USD)",
      address: priceFeeds.GOV_USD,
      constructorArgs: [8, 50000000],
    },
    {
      name: "ChainlinkPriceOracle",
      address: contracts.ChainlinkPriceOracle,
      constructorArgs: [deploymentInfo.deployer, 3600],
    },
    {
      name: "CollateralVault",
      address: contracts.CollateralVault,
      constructorArgs: [deploymentInfo.deployer],
    },
    {
      name: "ProtocolEngine",
      address: contracts.ProtocolEngine,
      constructorArgs: [
        deploymentInfo.deployer,
        contracts.STB,
        contracts.GOV,
        contracts.CollateralVault,
        contracts.ChainlinkPriceOracle,
        15000,
      ],
    },
    {
      name: "ProtocolGovernor",
      address: contracts.Governor,
      constructorArgs: [contracts.GOV],
    },
    {
      name: "Timelock",
      address: contracts.Timelock,
      constructorArgs: [3600, [contracts.Governor], [contracts.Governor]],
    },
    {
      name: "GOVAirdrop",
      address: contracts.GOVAirdrop,
      constructorArgs: [
        contracts.GOV,
        Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60,
        deploymentInfo.deployer,
      ],
    },
    {
      name: "GOVRewardDistributor",
      address: contracts.GOVRewardDistributor,
      constructorArgs: [
        contracts.GOV,
        contracts.ProtocolEngine,
        "20000000000000000", // 0.02 ether
        "100000000000000000000000", // 100000 ether
        deploymentInfo.deployer,
      ],
    },
    {
      name: "LiquidityMining",
      address: contracts.LiquidityMining,
      constructorArgs: [
        contracts.STBUSDC_LP,
        contracts.GOV,
        "1000000000000000000", // 1 ether
        deploymentInfo.deployer,
      ],
    },
    {
      name: "DIDRegistry",
      address: contracts.DIDRegistry,
      constructorArgs: [deploymentInfo.deployer],
    },
    {
      name: "VerifiableCredential",
      address: contracts.VerifiableCredential,
      constructorArgs: [deploymentInfo.deployer],
    },
    {
      name: "IdentityAttribute",
      address: contracts.IdentityAttribute,
      constructorArgs: [deploymentInfo.deployer],
    },
    {
      name: "MockWETH",
      address: contracts.MockWETH,
      constructorArgs: [],
    },
    {
      name: "SwapRouter",
      address: contracts.SwapRouter,
      constructorArgs: [
        deploymentInfo.uniswapV3.SwapRouter,
        contracts.MockWETH,
        deploymentInfo.realUSDC,
        contracts.STB,
      ],
    },
    {
      name: "Mock LP Token (STBUSDC_LP)",
      address: contracts.STBUSDC_LP,
      constructorArgs: [],
    },
  ];

  for (const task of verificationTasks) {
    console.log(`\nVerifying ${task.name}...`);
    console.log(`Address: ${task.address}`);

    try {
      await hre.run("verify:verify", {
        address: task.address,
        constructorArguments: task.constructorArgs,
      });
      console.log(`Verified: ${task.name}`);
    } catch (error) {
      if (error.message.includes("Already Verified")) {
        console.log(`Already verified: ${task.name}`);
      } else {
        console.error(`Failed: ${task.name} —`, error.message);
      }
    }
  }

  console.log("\n=== Verification Complete ===");
  console.log("View contracts at https://sepolia.etherscan.io/");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
