# Forensic Evidence Chain of Custody DApp

A decentralized application that records every handover of a piece of digital evidence on Ethereum,
so a court can verify — without trusting any single party — that the evidence was never altered
or held by an unauthorized person.

> Mini-project "Projet DApps" — Blockchain module, TEK-UP.
> Full specification: [`docs/cahier-des-charges.pdf`](docs/cahier-des-charges.pdf).

## Features

- Role-based access (Admin, Investigator, Forensic Analyst, Judge) with OpenZeppelin `AccessControl`
- Evidence registered by its **SHA-256 hash**, computed in the browser (the file never leaves the computer)
- **Two-step custody transfer**: custody moves only when the receiver signs
- Action log per evidence item (image copied, analysis started, report attached, note)
- Public, wallet-free **integrity verification** of a file against its registered hash
- Judge decision (admit / reject) and case closure, recorded permanently
- Custody timeline rebuilt from contract events, each entry linked to Etherscan

## Tech stack

| Layer | Tool |
|---|---|
| Smart contract | Solidity 0.8.28, OpenZeppelin Contracts 5.6 |
| Framework | Hardhat 3 (tests, coverage, Ignition deployment, Etherscan verification) |
| Front-end | React + Vite + TypeScript, ethers.js v6 |
| Wallet / network | MetaMask, Sepolia testnet (chain ID 11155111) |
| Security | Slither static analysis |

## Project structure

```
contracts/            EvidenceCustody.sol
test/                 EvidenceCustody.t.sol (Solidity unit tests)
                      EvidenceCustody.test.ts (TypeScript end-to-end scenario)
ignition/modules/     EvidenceCustody.ts (deployment module)
scripts/              seed-demo.ts (grants demo roles)
frontend/             React single-page app
docs/                 specification, report, screenshots, slides
```

## Prerequisites

- Node.js 22 or newer
- Python 3.10+ with `slither-analyzer` and `solc-select` (for static analysis)
- MetaMask browser extension

## Getting started

```bash
npm install
npm run compile
npm test               # Solidity + TypeScript tests
npm run coverage       # coverage report
npm run slither        # static analysis
```

### Local deployment

```bash
npm run node           # terminal 1: local chain with funded accounts
npm run deploy:local   # terminal 2
```

### Sepolia deployment

Secrets are stored in the encrypted Hardhat keystore — never in the code or in a committed file:

```bash
npx hardhat keystore set SEPOLIA_RPC_URL
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
npx hardhat keystore set ETHERSCAN_API_KEY
npm run deploy:sepolia
```

## Security notes

- Only hashes, neutral case references and short descriptions are stored on-chain — no evidence and no personal data.
- Sepolia is used for the course demo only; a real deployment would use a permissioned network.
- Use dedicated test wallets only.

## License

MIT
