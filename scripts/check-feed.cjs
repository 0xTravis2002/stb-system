const hre = require("hardhat");
async function main() {
  const addrs = {
    "ETH_USD": "0x694AA176935761AD75b8405150FD8f823846B53F",
    "USDC_USD": "0xa2F78aB2355f8B4780e9108DC72faacA749a6D65",
  };
  for (const [name, addr] of Object.entries(addrs)) {
    const code = await hre.ethers.provider.getCode(addr);
    console.log(`${name} (${addr}): code length = ${code.length} ${code === "0x" ? "(NO CONTRACT)" : ""}`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
