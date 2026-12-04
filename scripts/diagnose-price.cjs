const hre = require("hardhat");
const { formatUnits } = hre.ethers;

const ENGINE = "0xae835061F3B1662d145d8bbBAEC32eefb8326c7F";
const ORACLE = "0xbdf868e14Df3aa7B9cA955334643706d301144CA";

const ENGINE_ABI = [
  "function getSupportedCollateralsCount() view returns (uint256)",
  "function supportedCollaterals(uint256) view returns (address)",
];
const ORACLE_ABI = [
  "function hasPriceFeed(address) view returns (bool)",
  "function getPrice(address) view returns (uint256)",
  "function priceFeeds(address) view returns (address)",
];

async function main() {
  const engine = await hre.ethers.getContractAt(ENGINE_ABI, ENGINE);
  const oracle = await hre.ethers.getContractAt(ORACLE_ABI, ORACLE);

  const count = await engine.getSupportedCollateralsCount();
  console.log("supportedCollaterals count:", count.toString());

  for (let i = 0; i < Number(count); i++) {
    const addr = await engine.supportedCollaterals(i);
    console.log(`\n[${i}] collateral address:`, addr);
    const has = await oracle.hasPriceFeed(addr);
    console.log("  hasPriceFeed:", has);
    const feed = await oracle.priceFeeds(addr);
    console.log("  priceFeeds mapping:", feed);
    try {
      const price = await oracle.getPrice(addr);
      console.log("  getPrice:", formatUnits(price, 8), "USD");
    } catch (e) {
      console.log("  getPrice ERROR:", e.shortMessage || e.message);
    }
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
