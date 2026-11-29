import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Deploys EvidenceCustody. The deploying account becomes DEFAULT_ADMIN_ROLE.
 *
 *   npx hardhat ignition deploy ignition/modules/EvidenceCustody.ts --network localhost
 *   npx hardhat ignition deploy ignition/modules/EvidenceCustody.ts --network sepolia --verify
 */
export default buildModule("EvidenceCustodyModule", (m) => {
  const evidenceCustody = m.contract("EvidenceCustody");
  return { evidenceCustody };
});
