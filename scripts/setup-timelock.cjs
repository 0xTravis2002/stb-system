const hre = require("hardhat");

// Sepolia Timelock address (from deployments-sepolia.json)
const TIMELOCK = "0xaAD7Dc98F58B3038477EDA16271bD64cDAE06884";

const TIMELOCK_ABI = [
  "function grantRole(bytes32 role, address account) external",
  "function hasRole(bytes32 role, address account) view returns (bool)",
];

// Role hashes (keccak256 of the role name, same as OpenZeppelin TimelockController)
const PROPOSER_ROLE = hre.ethers.keccak256(hre.ethers.toUtf8Bytes("PROPOSER_ROLE"));
const EXECUTOR_ROLE = hre.ethers.keccak256(hre.ethers.toUtf8Bytes("EXECUTOR_ROLE"));

async function main() {
  const [owner] = await hre.ethers.getSigners();
  console.log("Operator (timelock admin):", owner.address);

  const timelock = await hre.ethers.getContractAt(TIMELOCK_ABI, TIMELOCK);

  // Open scheduling/execution to everyone. Proposals are already vote-approved,
  // so scheduling/executing merely enacts an approved decision (permissionless).
  for (const [role, name] of [
    [PROPOSER_ROLE, "PROPOSER_ROLE"],
    [EXECUTOR_ROLE, "EXECUTOR_ROLE"],
  ]) {
    if (await timelock.hasRole(role, hre.ethers.ZeroAddress)) {
      console.log(`${name} already open to everyone`);
      continue;
    }
    await (await timelock.grantRole(role, hre.ethers.ZeroAddress)).wait();
    console.log(`Granted ${name} to address(0) (open to all)`);
  }

  console.log("\n=== Done ===");
  console.log("The Governance page can now queue proposals and execute them via the Timelock.");
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
