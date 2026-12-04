const hre = require("hardhat");
const { formatUnits } = hre.ethers;

const ORACLE = "0xbdf868e14Df3aa7B9cA955334643706d301144CA";

const ORACLE_ABI = [
  "function maxPriceStaleness() view returns (uint256)",
  "function setMaxPriceStaleness(uint256) external",
  "function getPrice(address) view returns (uint256)",
];

const STB = "0x89895f19E49B1dc381f2f6e1dE944fb1A577d387";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const ZERO = "0x0000000000000000000000000000000000000000";

async function main() {
  const [owner] = await hre.ethers.getSigners();
  console.log("Operator:", owner.address);
  const oracle = await hre.ethers.getContractAt(ORACLE_ABI, ORACLE);

  const old = await oracle.maxPriceStaleness();
  console.log("old maxPriceStaleness:", old.toString(), "s");

  const ONE_YEAR = 365 * 24 * 3600; // 31536000 s
  await (await oracle.setMaxPriceStaleness(ONE_YEAR)).wait();
  console.log("new maxPriceStaleness:", ONE_YEAR, "s (1 year)");

  for (const [name, addr] of [["STB", STB], ["USDC", USDC], ["ETH", ZERO]]) {
    try {
      const p = await oracle.getPrice(addr);
      console.log(`${name} price:`, formatUnits(p, 8), "USD");
    } catch (e) {
      console.log(`${name} price ERROR:`, e.shortMessage || e.message);
    }
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
