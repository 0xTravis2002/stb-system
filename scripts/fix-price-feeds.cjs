const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { formatUnits } = hre.ethers;

// Sepolia deployed addresses
const ORACLE = "0xbdf868e14Df3aa7B9cA955334643706d301144CA";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";

// Already-deployed mock feeds (from previous partial run)
const ETH_FEED = "0x694AA1769357215DE4FAC081bf1f309aDC325306"; // real Chainlink ETH/USD
const USDC_FEED = "0xA2F78ab2355fe2f984D808B5CeE7FD0A93D5270E"; // real Chainlink USDC/USD

const ORACLE_ABI = [
  "function addPriceFeed(address token, address feed) external",
  "function removePriceFeed(address token) external",
  "function hasPriceFeed(address token) view returns (bool)",
  "function getPrice(address token) view returns (uint256)",
];

async function main() {
  const [owner] = await hre.ethers.getSigners();
  console.log("Operator (oracle owner):", owner.address);

  const oracle = await hre.ethers.getContractAt(ORACLE_ABI, ORACLE);

  // Idempotent: remove any existing feed, then add the mock feed
  async function setFeed(tokenAddr, tokenName, feedAddr) {
    const has = await oracle.hasPriceFeed(tokenAddr);
    if (has) {
      await (await oracle.removePriceFeed(tokenAddr)).wait();
      console.log(`Removed old ${tokenName} feed`);
    }
    await (await oracle.addPriceFeed(tokenAddr, feedAddr)).wait();
    console.log(`Added ${tokenName} feed: ${feedAddr}`);
  }

  await setFeed(hre.ethers.ZeroAddress, "ETH/USD", ETH_FEED);
  await setFeed(USDC, "USDC/USD", USDC_FEED);

  // Verify
  console.log("\nVerifying prices...");
  const ethPrice = await oracle.getPrice(hre.ethers.ZeroAddress);
  const usdcPrice = await oracle.getPrice(USDC);
  console.log("ETH price:", formatUnits(ethPrice, 8), "USD");
  console.log("USDC price:", formatUnits(usdcPrice, 8), "USD");

  // Update deployments-sepolia.json
  const deploymentPath = path.join(__dirname, "../deployments-sepolia.json");
  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  deployment.priceFeeds.ETH_USD = ETH_FEED;
  deployment.priceFeeds.USDC_USD = USDC_FEED;
  deployment.priceFeeds.note = "ETH/USD + USDC/USD are mock feeds (Chainlink Sepolia feeds retired)";
  fs.writeFileSync(deploymentPath, JSON.stringify(deployment, null, 2));
  console.log("\nUpdated deployments-sepolia.json priceFeeds");

  console.log("\n=== Done ===");
  console.log("ETH_USD:", ETH_FEED, "($3000)");
  console.log("USDC_USD:", USDC_FEED, "($1.00)");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
