/**
 * Pre-flight check before deploying (read-only: sends no transaction, costs nothing).
 *
 *   npx hardhat run scripts/preflight.ts --network sepolia
 *
 * Checks: the network answers, the chain ID, which account would deploy (must be the admin from
 * scripts/demo-accounts.json), the balances of the 4 demo accounts, and an estimate of the
 * deployment cost at the current gas price.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { network } from "hardhat";

const { ethers, networkName } = await network.create();
const ok = (msg: string) => console.log(`  [ OK ] ${msg}`);
const warn = (msg: string) => console.log(`  [WARN] ${msg}`);
const fail = (msg: string) => console.log(`  [FAIL] ${msg}`);
let problems = 0;

console.log(`\nPre-flight check on "${networkName}"\n`);

// 1. Network
const { chainId } = await ethers.provider.getNetwork();
const block = await ethers.provider.getBlockNumber();
ok(`Network answers: chain ID ${chainId}, latest block ${block}`);
if (networkName === "sepolia" && chainId !== 11155111n) {
  fail("This is not Sepolia (expected chain ID 11155111). Check SEPOLIA_RPC_URL.");
  problems++;
}

// 2. Deployer = admin?
const [deployer] = await ethers.getSigners();
const config = JSON.parse(await readFile(new URL("./demo-accounts.json", import.meta.url), "utf8"));
const accounts: Record<string, string> | undefined = config[networkName];
console.log(`\n  Deployer (from the private key): ${deployer.address}`);
if (accounts?.admin) {
  if (deployer.address.toLowerCase() === accounts.admin.toLowerCase()) ok("Deployer is the Admin account from demo-accounts.json");
  else {
    fail(`Deployer is NOT the Admin (${accounts.admin}). Wrong private key in the keystore?`);
    problems++;
  }
}

// 3. Balances
console.log("\n  Balances:");
const people = accounts ?? { deployer: deployer.address };
for (const [label, addr] of Object.entries(people)) {
  const bal = await ethers.provider.getBalance(addr);
  console.log(`    ${label.padEnd(13)} ${addr}  ${ethers.formatEther(bal)} ETH`);
}

// 4. Deployment size and cost estimate.
// Run with `--build-profile production` (as the npm script does): Ignition deploys the optimized
// production build, which is much smaller than the default test build.
const TX_GAS_CAP = 16_777_216n; // per-transaction gas limit (EIP-7825)
const factory = await ethers.getContractFactory("EvidenceCustody");
const deployTx = await factory.getDeployTransaction();
const runtimeSize = ((await ethers.provider.call({ ...deployTx, from: deployer.address })).length - 2) / 2;
const gas = await ethers.provider.estimateGas({ ...deployTx, from: deployer.address });
const fee = await ethers.provider.getFeeData();
const price = fee.maxFeePerGas ?? fee.gasPrice ?? 0n;
const cost = gas * price;
const balance = await ethers.provider.getBalance(deployer.address);
console.log(`\n  Contract code: ${runtimeSize.toLocaleString()} bytes`);
console.log(`  Deployment: ~${gas.toLocaleString()} gas x ${ethers.formatUnits(price, "gwei")} gwei = ~${ethers.formatEther(cost)} ETH (upper bound)`);
if (gas > TX_GAS_CAP) {
  fail(`Deployment needs more gas than one transaction may use (${TX_GAS_CAP.toLocaleString()}). Did you run it with --build-profile production?`);
  problems++;
} else if (gas > (TX_GAS_CAP * 9n) / 10n) warn("Deployment gas is close to the per-transaction limit");
else ok(`Deployment fits in one transaction (limit ${TX_GAS_CAP.toLocaleString()} gas)`);
if (balance > cost * 2n) ok("Admin balance covers the deployment with margin");
else if (balance > cost) warn("Admin balance covers the deployment, but with little margin for the role grants");
else {
  fail("Admin balance is too low for the deployment: get more Sepolia ETH");
  problems++;
}

// 5. Existing deployment?
if (existsSync(new URL(`../ignition/deployments/chain-${chainId}/deployed_addresses.json`, import.meta.url))) {
  warn(`A deployment already exists for chain ${chainId}: deploying again will reuse it (Ignition remembers).`);
}

console.log(problems ? `\n${problems} problem(s): fix them before deploying.\n` : "\nAll checks passed: ready to deploy.\n");
