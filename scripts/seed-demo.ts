/**
 * Seed script: grants the Investigator, Analyst and Judge roles to the demo accounts.
 *
 *   npx hardhat run scripts/seed-demo.ts --network localhost
 *   npx hardhat run scripts/seed-demo.ts --network sepolia
 *
 * - The contract address is read from the Hardhat Ignition deployment of the current chain.
 * - On the local Hardhat chain (31337), the actors are the built-in test accounts #1, #2, #3.
 * - On other networks, the actors come from scripts/demo-accounts.json.
 * - Must be run by the admin (the deployer). Safe to run several times: roles already held are skipped.
 */
import { readFile } from "node:fs/promises";
import { network } from "hardhat";

const MODULE_ID = "EvidenceCustodyModule#EvidenceCustody";
const LOCAL_CHAIN_ID = 31337n;

type Actors = { investigator: string; analyst: string; judge: string };

const { ethers, networkName } = await network.create();
const chainId = (await ethers.provider.getNetwork()).chainId;
console.log(`Network: ${networkName} (chain ID ${chainId})`);

// 1. Find the deployed contract.
const deploymentFile = new URL(`../ignition/deployments/chain-${chainId}/deployed_addresses.json`, import.meta.url);
let deployed: Record<string, string>;
try {
  deployed = JSON.parse(await readFile(deploymentFile, "utf8"));
} catch {
  throw new Error(`No Ignition deployment found for chain ${chainId}. Deploy the contract first.`);
}
const address = deployed[MODULE_ID];
if (!address) throw new Error(`"${MODULE_ID}" not found in ${deploymentFile.pathname}`);
if ((await ethers.provider.getCode(address)) === "0x") {
  throw new Error(`No contract at ${address} on chain ${chainId}. Was the local node restarted? Redeploy first.`);
}
const custody = await ethers.getContractAt("EvidenceCustody", address);
console.log(`EvidenceCustody: ${address}`);

// 2. Resolve the demo actors.
let actors: Actors;
if (chainId === LOCAL_CHAIN_ID) {
  const [, investigator, analyst, judge] = await ethers.getSigners();
  actors = { investigator: investigator.address, analyst: analyst.address, judge: judge.address };
} else {
  const config = JSON.parse(await readFile(new URL("./demo-accounts.json", import.meta.url), "utf8"));
  actors = config[networkName];
  if (!actors) throw new Error(`No demo accounts for network "${networkName}" in scripts/demo-accounts.json`);
}
for (const [label, addr] of Object.entries(actors)) {
  if (!ethers.isAddress(addr)) throw new Error(`Invalid ${label} address: ${addr}`);
}

// 3. The caller must be the admin.
const [admin] = await ethers.getSigners();
if (!(await custody.hasRole(await custody.DEFAULT_ADMIN_ROLE(), admin.address))) {
  throw new Error(`${admin.address} is not the admin of this contract: run the script with the deployer account.`);
}
console.log(`Admin:           ${admin.address}\n`);

// 4. Grant each missing role and wait for confirmation.
const grants: [label: string, role: string, account: string][] = [
  ["INVESTIGATOR_ROLE", await custody.INVESTIGATOR_ROLE(), actors.investigator],
  ["ANALYST_ROLE", await custody.ANALYST_ROLE(), actors.analyst],
  ["JUDGE_ROLE", await custody.JUDGE_ROLE(), actors.judge],
];

for (const [label, role, account] of grants) {
  if (await custody.hasRole(role, account)) {
    console.log(`= ${label.padEnd(17)} ${account}  (already granted)`);
    continue;
  }
  const tx = await custody.grantRole(role, account);
  const receipt = await tx.wait();
  console.log(`+ ${label.padEnd(17)} ${account}  tx ${receipt?.hash}`);
}

console.log("\nDone. The demo accounts can now use the DApp.");
