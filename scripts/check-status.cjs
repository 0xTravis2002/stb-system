const hre = require("hardhat");
const { formatEther, formatUnits } = hre.ethers;

const CONTRACTS = {
  STB: "0x89895f19E49B1dc381f2f6e1dE944fb1A577d387",
  CollateralVault: "0x1B1Ed6c2867d853F7cB75B3983ABbAE70E266698",
  ChainlinkPriceOracle: "0xbdf868e14Df3aa7B9cA955334643706d301144CA",
  USDC: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
};

const ERC20 = ["function totalSupply() view returns (uint256)"];
const VAULT = ["function getTotalCollateralBalance(address) view returns (uint256)"];
const ORACLE = ["function getPrice(address) view returns (uint256)"];

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("Querying from:", deployer.address);

  const stb = await hre.ethers.getContractAt(ERC20, CONTRACTS.STB);
  const vault = await hre.ethers.getContractAt(VAULT, CONTRACTS.CollateralVault);
  const oracle = await hre.ethers.getContractAt(ORACLE, CONTRACTS.ChainlinkPriceOracle);

  const stbSupply = await stb.totalSupply();
  console.log("\nSTB totalSupply:", formatEther(stbSupply), "STB");

  const usdcBal = await vault.getTotalCollateralBalance(CONTRACTS.USDC);
  console.log("Vault USDC balance:", formatUnits(usdcBal, 6), "USDC");

  const ethBal = await hre.ethers.provider.getBalance(CONTRACTS.CollateralVault);
  console.log("Vault ETH balance:", formatEther(ethBal), "ETH");

  let stbPrice, usdcPrice, ethPrice;
  try { stbPrice = await oracle.getPrice(CONTRACTS.STB); console.log("STB price:", formatUnits(stbPrice, 8), "USD"); } catch (e) { console.log("STB price error:", e.shortMessage || e.message); }
  try { usdcPrice = await oracle.getPrice(CONTRACTS.USDC); console.log("USDC price:", formatUnits(usdcPrice, 8), "USD"); } catch (e) { console.log("USDC price error:", e.shortMessage || e.message); }
  try { ethPrice = await oracle.getPrice(hre.ethers.ZeroAddress); console.log("ETH price:", formatUnits(ethPrice, 8), "USD"); } catch (e) { console.log("ETH price error:", e.shortMessage || e.message); }

  const totalStbValue = Number(formatEther(stbSupply)) * Number(formatUnits(stbPrice || 0n, 8));
  const totalCollateralValue =
    Number(formatUnits(usdcBal, 6)) * Number(formatUnits(usdcPrice || 0n, 8)) +
    Number(formatEther(ethBal)) * Number(formatUnits(ethPrice || 0n, 8));

  console.log("\n=== Actual collateral ratio (RiskManager formula) ===");
  console.log("totalCollateralValue:", totalCollateralValue.toFixed(2), "USD");
  console.log("totalStbValue:", totalStbValue.toFixed(2), "USD");
  if (totalStbValue > 0) {
    console.log("actualCollateralRatio:", ((totalCollateralValue / totalStbValue) * 100).toFixed(2), "%");
  } else {
    console.log("actualCollateralRatio: Infinity (no STB in circulation → UI shows 300% placeholder)");
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
