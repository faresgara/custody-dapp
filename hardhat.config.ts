import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

/**
 * Hardhat 3 configuration — Forensic Evidence Chain of Custody DApp.
 *
 * Secrets (RPC URL, deployer private key, Etherscan API key) are NEVER written here.
 * They are read at runtime through `configVariable(...)`, which looks them up in the
 * encrypted Hardhat keystore (`npx hardhat keystore set <NAME>`) or in environment
 * variables. See README.md > "Secrets".
 */
export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],

  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
      },
      production: {
        version: "0.8.28",
        settings: {
          optimizer: { enabled: true, runs: 200 },
        },
      },
    },
  },

  networks: {
    // In-process simulated chain used by `npx hardhat test`.
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    // Public testnet used for the demo (chain ID 11155111).
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },

  verify: {
    etherscan: {
      apiKey: configVariable("ETHERSCAN_API_KEY"),
    },
  },
});
