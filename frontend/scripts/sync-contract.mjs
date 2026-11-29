/**
 * Copies the contract ABI and the deployed addresses from the Hardhat project into the front-end.
 *
 *   ../artifacts/contracts/EvidenceCustody.sol/EvidenceCustody.json  -> src/contract/EvidenceCustody.abi.json
 *   ../ignition/deployments/chain-<id>/{deployed_addresses.json, journal.jsonl} -> src/contract/deployments.json
 *
 * Runs automatically before `npm run dev` and `npm run build`. If the Hardhat outputs are missing
 * (e.g. when the front-end is built alone on a hosting service), the committed files are kept.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const outDir = join(here, "..", "src", "contract");
const MODULE_ID = "EvidenceCustodyModule#EvidenceCustody";

// 1. ABI
const artifact = join(root, "artifacts", "contracts", "EvidenceCustody.sol", "EvidenceCustody.json");
if (existsSync(artifact)) {
  const { abi } = JSON.parse(readFileSync(artifact, "utf8"));
  writeFileSync(join(outDir, "EvidenceCustody.abi.json"), JSON.stringify(abi, null, 2) + "\n");
  console.log("[sync] ABI updated from Hardhat artifacts");
} else {
  console.warn("[sync] No Hardhat artifact found (run `npx hardhat compile` in the root). Keeping the existing ABI.");
}

// 2. Deployments (address + block, per chain)
const deploymentsDir = join(root, "ignition", "deployments");
const outFile = join(outDir, "deployments.json");
const deployments = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")) : {};

if (existsSync(deploymentsDir)) {
  for (const dir of readdirSync(deploymentsDir)) {
    const match = /^chain-(\d+)$/.exec(dir);
    if (!match) continue;
    const chainId = match[1];
    const addressesFile = join(deploymentsDir, dir, "deployed_addresses.json");
    if (!existsSync(addressesFile)) continue;
    const address = JSON.parse(readFileSync(addressesFile, "utf8"))[MODULE_ID];
    if (!address) continue;

    // The deployment block lets the app read events from there instead of from block 0.
    let deployBlock = 0;
    const journal = join(deploymentsDir, dir, "journal.jsonl");
    if (existsSync(journal)) {
      for (const line of readFileSync(journal, "utf8").split("\n")) {
        if (!line.includes('"receipt"')) continue;
        const entry = JSON.parse(line);
        if (entry.futureId === MODULE_ID && entry.receipt?.blockNumber !== undefined) {
          deployBlock = Number(entry.receipt.blockNumber);
        }
      }
    }
    deployments[chainId] = { address, deployBlock };
    console.log(`[sync] chain ${chainId}: ${address} (block ${deployBlock})`);
  }
} else {
  console.warn("[sync] No Ignition deployments found. Keeping the existing deployments file.");
}

writeFileSync(outFile, JSON.stringify(deployments, null, 2) + "\n");
